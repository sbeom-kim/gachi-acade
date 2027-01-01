/**
 * seotda.js - 가치아케이드 2장 섯다 (Seotda)
 * 2~5인 실시간 멀티플레이 & AI 봇 지원, 판돈/베팅 시스템, 정통 족보(38광땡~망통, 암행어사, 땡잡이, 구사)
 */
const SeotdaGame = (() => {
  'use strict';

  /* ── 화투패 20장 정의 ── */
  const HWATU_CARDS = [
    { id: '1_gwang', month: 1, type: 'gwang', name: '1광', img: 'assets/hwatu/1_gwang.svg' },
    { id: '1_pi',    month: 1, type: 'pi',    name: '1삥', img: 'assets/hwatu/1_pi.svg' },
    { id: '2_yul',   month: 2, type: 'yul',   name: '2열', img: 'assets/hwatu/2_yul.svg' },
    { id: '2_pi',    month: 2, type: 'pi',    name: '2피', img: 'assets/hwatu/2_pi.svg' },
    { id: '3_gwang', month: 3, type: 'gwang', name: '3광', img: 'assets/hwatu/3_gwang.svg' },
    { id: '3_pi',    month: 3, type: 'pi',    name: '3피', img: 'assets/hwatu/3_pi.svg' },
    { id: '4_yul',   month: 4, type: 'yul',   name: '4열', img: 'assets/hwatu/4_yul.svg' },
    { id: '4_pi',    month: 4, type: 'pi',    name: '4피', img: 'assets/hwatu/4_pi.svg' },
    { id: '5_yul',   month: 5, type: 'yul',   name: '5열', img: 'assets/hwatu/5_yul.svg' },
    { id: '5_pi',    month: 5, type: 'pi',    name: '5피', img: 'assets/hwatu/5_pi.svg' },
    { id: '6_yul',   month: 6, type: 'yul',   name: '6열', img: 'assets/hwatu/6_yul.svg' },
    { id: '6_pi',    month: 6, type: 'pi',    name: '6피', img: 'assets/hwatu/6_pi.svg' },
    { id: '7_yul',   month: 7, type: 'yul',   name: '7열', img: 'assets/hwatu/7_yul.svg' },
    { id: '7_pi',    month: 7, type: 'pi',    name: '7피', img: 'assets/hwatu/7_pi.svg' },
    { id: '8_gwang', month: 8, type: 'gwang', name: '8광', img: 'assets/hwatu/8_gwang.svg' },
    { id: '8_yul',   month: 8, type: 'yul',   name: '8열', img: 'assets/hwatu/8_yul.svg' },
    { id: '9_yul',   month: 9, type: 'yul',   name: '9열', img: 'assets/hwatu/9_yul.svg' },
    { id: '9_pi',    month: 9, type: 'pi',    name: '9피', img: 'assets/hwatu/9_pi.svg' },
    { id: '10_yul',  month: 10, type: 'yul',  name: '10열', img: 'assets/hwatu/10_yul.svg' },
    { id: '10_pi',   month: 10, type: 'pi',   name: '10피', img: 'assets/hwatu/10_pi.svg' },
  ];
  const CARD_BACK_IMG = 'assets/hwatu/card_back.svg';

  /* ── 족보 랭크 상수 ── */
  const HAND_RANK = {
    GWANG_38: 100,    // 38광땡
    GWANG_13_18: 90,  // 13광땡, 18광땡
    DDAENG_10: 80,    // 장땡
    // 9땡~1땡: 70 + month (71~79)
    ALLI: 65,         // 알리 (1+2)
    DOKSA: 60,        // 독사 (1+4)
    GUBBING: 55,      // 구삥 (1+9)
    JANGBBING: 50,    // 장삥 (1+10)
    JANGSA: 45,       // 장사 (4+10)
    SERYUK: 40,       // 세륙 (4+6)
    // 갑오(9끗): 29
    // 8끗~1끗: 20 + k (21~28)
    // 망통: 10
  };

  /* ── 게임 상태 변수 ── */
  let _container = null;
  let _onResult = null;
  let _context = null;
  let _myId = null;
  let _isHost = false;

  const START_CHIPS = 10000;
  const DEFAULT_ANTE = 100;

  /* ── 자연스러운 플레이어 닉네임 풀 ── */
  const BOT_NICKNAMES = [
    '민준', '서연', '지훈', '하은', '도윤',
    '수빈', '현우', '예진', '주원', '유진'
  ];

  let _state = {
    round: 1,
    pot: 0,
    carryOverPot: 0,    // 구사/나가리 이월 판돈
    currentTurnIdx: 0,
    bettingStage: 1,    // 1: 1차 베팅(1장 수령), 2: 2차 베팅(2장 수령), 3: 쇼다운
    highestBet: 0,
    lastRaiseAmount: DEFAULT_ANTE,
    hasRaiseInStage: false,
    dealerIdx: 0,
    isGameOver: false,
    isNagari: false,    // 구사 재경기 플래그
    nagariReason: '',
    showdownReason: '',
    turnTimeLeft: 15,
    turnSeq: 0,
    endMode: '',
    endReason: '',
    players: [],        // { id, name, isBot, chips, currentBet, totalBet, folded, hasActed, inRematch, isWinner, wonAmount, leftGame, cards: [] }
    deck: []
  };

  let _botTimer = null;
  let _turnCountdownTimer = null;
  let _roundTransitionTimer = null;
  let _endResultScheduled = false;
  let _turnTimeLeft = 15;
  let _localRevealedIds = new Set();
  let _localRevealedRound = 0;
  let _pendingActionLock = false;
  let _isDevMode = false;

  /* ═══════════════════════════════════════════════════════════════════
     1. 족보 계산기 (Hand Evaluator)
     ═══════════════════════════════════════════════════════════════════ */
  function evaluateHand(card1, card2) {
    if (!card1 || !card2) return { rank: 0, name: '패 대기 중', desc: '' };

    const c1 = typeof card1 === 'string' ? HWATU_CARDS.find(c => c.id === card1) : card1;
    const c2 = typeof card2 === 'string' ? HWATU_CARDS.find(c => c.id === card2) : card2;
    if (!c1 || !c2) return { rank: 0, name: '미확인 패', desc: '' };

    const m1 = Math.min(c1.month, c2.month);
    const m2 = Math.max(c1.month, c2.month);

    const hasId = (id) => c1.id === id || c2.id === id;

    // 1. 38광땡
    if (hasId('3_gwang') && hasId('8_gwang')) {
      return { rank: HAND_RANK.GWANG_38, name: '38광땡', desc: '최상위 광땡', isSpecial: '38gwang' };
    }

    // 2. 13광땡, 18광땡
    if (hasId('1_gwang') && hasId('3_gwang')) {
      return { rank: HAND_RANK.GWANG_13_18, name: '13광땡', desc: '광땡 (암행어사 주의)', isSpecial: '13gwang' };
    }
    if (hasId('1_gwang') && hasId('8_gwang')) {
      return { rank: HAND_RANK.GWANG_13_18, name: '18광땡', desc: '광땡 (암행어사 주의)', isSpecial: '18gwang' };
    }

    // 3. 특수 족보 판별 (암행어사, 땡잡이, 멍구, 구사)
    const isAmhaeng = hasId('4_yul') && hasId('7_yul');
    const isDdaengJabi = hasId('3_gwang') && hasId('7_yul');
    const isMeongGu = hasId('4_yul') && hasId('9_yul');
    const isGusa = (m1 === 4 && m2 === 9) && !isMeongGu;

    // 4. 땡 (장땡 & 1땡~9땡)
    if (m1 === m2) {
      if (m1 === 10) {
        return { rank: HAND_RANK.DDAENG_10, name: '장땡', desc: '10월 쌍' };
      }
      return { rank: 70 + m1, name: `${m1}땡`, desc: `${m1}월 쌍` };
    }

    // 5. 알리, 독사, 구삥, 장삥, 장사, 세륙
    if (m1 === 1 && m2 === 2) return { rank: HAND_RANK.ALLI, name: '알리', desc: '1 · 2 조합' };
    if (m1 === 1 && m2 === 4) return { rank: HAND_RANK.DOKSA, name: '독사', desc: '1 · 4 조합' };
    if (m1 === 1 && m2 === 9) return { rank: HAND_RANK.GUBBING, name: '구삥', desc: '1 · 9 조합' };
    if (m1 === 1 && m2 === 10) return { rank: HAND_RANK.JANGBBING, name: '장삥', desc: '1 · 10 조합' };
    if (m1 === 4 && m2 === 10) return { rank: HAND_RANK.JANGSA, name: '장사', desc: '4 · 10 조합' };
    if (m1 === 4 && m2 === 6) return { rank: HAND_RANK.SERYUK, name: '세륙', desc: '4 · 6 조합' };

    // 6. 특수 패 단독 보유 시 기본 명칭
    if (isAmhaeng) return { rank: 21, name: '암행어사', desc: '13·18광땡 제압 (기본 1끗)', isSpecial: 'amhaeng' };
    if (isDdaengJabi) return { rank: 10, name: '땡잡이', desc: '1~9땡 제압 (기본 망통)', isSpecial: 'ddaengjabi' };
    if (isMeongGu) return { rank: 13, name: '멍텅구리 구사', desc: '장땡 이하 재경기 (기본 3끗)', isSpecial: 'meonggu' };
    if (isGusa) return { rank: 23, name: '구사', desc: '알리 이하 재경기 (기본 3끗)', isSpecial: 'gusa' };

    // 7. 갑오 & 끗 & 망통
    const sumMod = (m1 + m2) % 10;
    if (sumMod === 9) return { rank: 29, name: '갑오', desc: '9끗' };
    if (sumMod === 0) return { rank: 10, name: '망통', desc: '0끗' };
    return { rank: 20 + sumMod, name: `${sumMod}끗`, desc: `${sumMod}끗` };
  }

  /* ═══════════════════════════════════════════════════════════════════
     2. 쇼다운 판정 (정통 특수 족보 상성 해결 & 다자 비교)
     ═══════════════════════════════════════════════════════════════════ */
  function resolveShowdown(activePlayers) {
    if (!activePlayers || activePlayers.length === 0) return { winners: [], isNagari: false, reason: '' };

    if (activePlayers.length === 1) {
      return { winners: [activePlayers[0]], isNagari: false, reason: '기권승' };
    }

    const evals = activePlayers.map(p => {
      const evalResult = evaluateHand(p.cards[0], p.cards[1]);
      return { player: p, eval: evalResult, effRank: evalResult.rank };
    });

    const has38Gwang = evals.some(e => e.eval.isSpecial === '38gwang');
    const hasOtherGwang = evals.some(e => e.eval.isSpecial === '13gwang' || e.eval.isSpecial === '18gwang');
    const hasDdaeng1to9 = evals.some(e => e.effRank >= 71 && e.effRank <= 79);
    const highestStandardRank = Math.max(...evals.map(e => e.effRank));

    // 1. 멍텅구리 구사(4열+9열): 광땡(38/13/18)이 없으면 재경기
    const meongGuPlayer = evals.find(e => e.eval.isSpecial === 'meonggu');
    if (meongGuPlayer && !has38Gwang && !hasOtherGwang) {
      return { winners: [], isNagari: true, reason: '멍텅구리 구사 · 재경기 (판돈 이월)' };
    }

    // 2. 일반 구사(4+9): 땡·광땡 없고 알리 이하일 때 재경기
    const gusaPlayer = evals.find(e => e.eval.isSpecial === 'gusa');
    if (gusaPlayer && highestStandardRank <= HAND_RANK.ALLI) {
      return { winners: [], isNagari: true, reason: '구사 · 재경기 (판돈 이월)' };
    }

    let counterMsg = '';

    // 3. 암행어사: 38광땡 없이 13/18광땡이 있으면 해당 광땡을 제압 (단 장땡/땡 등 상위 패가 있으면 정상 비교)
    const amhaengEntry = evals.find(e => e.eval.isSpecial === 'amhaeng');
    if (amhaengEntry && hasOtherGwang && !has38Gwang) {
      evals.forEach(e => {
        if (e.eval.isSpecial === '13gwang' || e.eval.isSpecial === '18gwang') {
          e.effRank = -1;
        }
      });
      counterMsg = '암행어사 (13·18광땡 제압)';
    }

    // 4. 땡잡이: 1~9땡을 제압 (상위 광땡/장땡/알리 등이 있으면 정상 비교, 없으면 땡잡이 승)
    const ddaengJabiEntry = evals.find(e => e.eval.isSpecial === 'ddaengjabi');
    if (ddaengJabiEntry && hasDdaeng1to9) {
      evals.forEach(e => {
        if (e.effRank >= 71 && e.effRank <= 79) {
          e.effRank = -1;
        }
      });
      if (!counterMsg) counterMsg = '땡잡이 (1~9땡 제압)';
    }

    const maxRank = Math.max(...evals.map(e => e.effRank));
    const topEntries = evals.filter(e => e.effRank === maxRank);
    const reason = (topEntries[0] === amhaengEntry && counterMsg)
      ? counterMsg
      : (topEntries[0] === ddaengJabiEntry && counterMsg)
        ? counterMsg
        : `${topEntries[0].eval.name} 승리`;

    return {
      winners: topEntries.map(e => e.player),
      isNagari: false,
      reason,
      evals
    };
  }

  /* ═══════════════════════════════════════════════════════════════════
     3. 초기화 & 생명주기
     ═══════════════════════════════════════════════════════════════════ */
  function init(container, onResult, context) {
    _container = container;
    _onResult = onResult;
    _context = context || {};
    _myId = String(_context.myId || 'host');
    _isDevMode = !!_context.isDevMode;
    _isHost = _isDevMode || !!_context.isHost || (typeof P2P !== 'undefined' && typeof P2P.isHost === 'function' && P2P.isHost());

    if (typeof P2P !== 'undefined' && typeof P2P.onMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
      P2P.onMessage(_onP2PMessage);
    }

    clearTimeout(_roundTransitionTimer);
    _endResultScheduled = false;
    _state.round = 1;
    _state.pot = 0;
    _state.carryOverPot = 0;
    _state.winnerId = null;
    _state.isGameOver = false;
    _state.isNagari = false;
    _state.nagariReason = '';
    _state.showdownReason = '';
    _state.turnTimeLeft = 15;
    _state.turnSeq = 0;
    _state.endMode = '';
    _state.endReason = '';
    _state.dealerIdx = 0;
    _localRevealedIds = new Set();
    _localRevealedRound = 0;
    _pendingActionLock = false;
    clearInterval(_turnCountdownTimer);
    _turnCountdownTimer = null;
    clearTimeout(_botTimer);
    _botTimer = null;

    // 참가자 목록 초기화 (최대 5인)
    const rawPlayers = (_context.players && _context.players.length > 0)
      ? _context.players.slice(0, 5)
      : [{ id: _myId, name: '나', isHost: true }];

    let botNickIdx = 0;
    const shuffledNicknames = [...BOT_NICKNAMES].sort(() => Math.random() - 0.5);

    _state.players = rawPlayers.map(p => {
      let assignedName = p.name || '플레이어';
      if (!_isDevMode && p.isBot && (!p.name || p.name.startsWith('테스트봇') || p.name.startsWith('봇') || p.name.startsWith('Bot'))) {
        assignedName = shuffledNicknames[botNickIdx++ % shuffledNicknames.length];
      }
      return {
        id: String(p.id),
        name: assignedName,
        isBot: _isDevMode ? false : !!p.isBot,
        chips: START_CHIPS,
        currentBet: 0,
        totalBet: 0,
        folded: false,
        hasActed: false,
        inRematch: false,
        isWinner: false,
        wonAmount: 0,
        leftGame: false,
        cards: [],
        hand: null,
        theme: p.theme,
        avatarIcon: p.avatarIcon || 'fa-solid fa-user'
      };
    });

    _renderTemplate();

    if (_isHost) {
      _startNewRound();
    }
  }

  function destroy() {
    clearTimeout(_botTimer);
    _botTimer = null;
    clearInterval(_turnCountdownTimer);
    _turnCountdownTimer = null;
    clearTimeout(_roundTransitionTimer);
    _roundTransitionTimer = null;
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
    }
    if (_container) _container.innerHTML = '';
  }

  /* ═══════════════════════════════════════════════════════════════════
     4. 라운드 진행 & 덱 관리
     ═══════════════════════════════════════════════════════════════════ */
  function _startNewRound() {
    if (_state.isGameOver) return;

    const isRematch = !!_state.isNagari;
    // 재경기 시 이전 라운드 생존자(올인 포함)는 참여 허용 (중도 퇴장자 제외)
    const eligiblePlayers = _state.players.filter(p => !p.leftGame && (p.chips > 0 || (isRematch && p.inRematch)));
    if (eligiblePlayers.length <= 1) {
      const topByChips = [..._state.players].filter(p => !p.leftGame).sort((a, b) => b.chips - a.chips)[0]
        || [..._state.players].sort((a, b) => b.chips - a.chips)[0];
      _handleMatchOver(eligiblePlayers[0] || topByChips);
      return;
    }

    // 덱 셔플 (Fisher-Yates)
    const deck = [...HWATU_CARDS];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    _state.deck = deck;

    if (!isRematch) {
      _state.pot = 0;
      _state.carryOverPot = 0;
    }
    _state.isNagari = false;
    _state.nagariReason = '';
    _state.showdownReason = '';
    _state.lastRaiseAmount = DEFAULT_ANTE;
    _state.hasRaiseInStage = false;
    _state.bettingStage = 1;
    _localRevealedIds = new Set();
    _localRevealedRound = _state.round;
    _pendingActionLock = false;

    let maxAnte = 0;
    _state.players.forEach(p => {
      const canJoin = !p.leftGame && (p.chips > 0 || (isRematch && p.inRematch));
      p.currentBet = 0;
      p.totalBet = 0;
      p.folded = !canJoin;
      p.hasActed = false;
      p.inRematch = false;
      p.isWinner = false;
      p.wonAmount = 0;
      p.cards = [];
      p.hand = null;

      if (!p.folded) {
        const ante = isRematch ? 0 : Math.min(p.chips, DEFAULT_ANTE);
        p.chips -= ante;
        p.currentBet = ante;
        p.totalBet = ante;
        _state.pot += ante;
        if (ante > maxAnte) maxAnte = ante;

        p.cards.push(_state.deck.pop());
      }
    });
    _state.highestBet = maxAnte;

    _state.dealerIdx = (_state.dealerIdx + 1) % _state.players.length;
    _state.currentTurnIdx = _findNextActableIdx(_state.dealerIdx);

    if (window.Sound) {
      if (!isRematch) Sound.playChipBet();
      setTimeout(() => Sound.playHwatuDeal(), 180);
    }

    // 전원 올인 등으로 행동 가능한 인원이 1명 이하이면 자동으로 2차전/쇼다운으로 연결
    const actableCount = _state.players.filter(p => !p.leftGame && !p.folded && p.chips > 0).length;
    if (actableCount <= 1) {
      _checkBettingStageComplete();
      return;
    }

    _startTurnTimer();
    _syncAndRender();
  }

  function _findNextActableIdx(fromIdx) {
    const len = _state.players.length;
    for (let i = 1; i <= len; i++) {
      const idx = (fromIdx + i) % len;
      if (!_state.players[idx].leftGame && !_state.players[idx].folded && _state.players[idx].chips > 0) {
        return idx;
      }
    }
    return fromIdx;
  }

  /* ═══════════════════════════════════════════════════════════════════
     5. 베팅 액션 처리 (다이, 체크, 콜, 삥, 따당, 하프, 쿼터, 올인)
     ═══════════════════════════════════════════════════════════════════ */
  function _resetOtherActed(raiserId) {
    _state.players.forEach(p => {
      if (String(p.id) !== String(raiserId) && !p.folded && p.chips > 0) {
        p.hasActed = false;
      }
    });
  }

  function handleBetAction(action, playerId) {
    if (_state.bettingStage >= 3) return;
    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer || String(curPlayer.id) !== String(playerId)) return;
    if (curPlayer.folded) return;

    clearInterval(_turnCountdownTimer);

    const neededToCall = Math.max(0, _state.highestBet - curPlayer.currentBet);

    switch (action) {
      case 'fold':
        curPlayer.folded = true;
        curPlayer.hasActed = true;
        if (window.Sound) Sound.playSeotdaFold();
        break;

      case 'check':
        if (neededToCall > 0) return;
        curPlayer.hasActed = true;
        if (window.Sound) Sound.playClick();
        break;

      case 'call': {
        if (neededToCall <= 0) return;
        const pay = Math.min(curPlayer.chips, neededToCall);
        curPlayer.chips -= pay;
        curPlayer.currentBet += pay;
        curPlayer.totalBet += pay;
        _state.pot += pay;
        curPlayer.hasActed = true;
        if (window.Sound) Sound.playChipBet();
        break;
      }

      case 'ping': { // 기본 판돈(100) 선 베팅
        if (neededToCall > 0 || _state.hasRaiseInStage || curPlayer.chips < DEFAULT_ANTE) return;
        const pay = Math.min(curPlayer.chips, DEFAULT_ANTE);
        curPlayer.chips -= pay;
        curPlayer.currentBet += pay;
        curPlayer.totalBet += pay;
        _state.pot += pay;
        _state.highestBet = curPlayer.currentBet;
        _state.lastRaiseAmount = pay;
        _state.hasRaiseInStage = true;
        curPlayer.hasActed = true;
        _resetOtherActed(curPlayer.id);
        if (window.Sound) Sound.playChipBet();
        break;
      }

      case 'dadang': { // 직전 베팅 상승분의 2배 레이즈
        const raise = Math.max(DEFAULT_ANTE, _state.lastRaiseAmount * 2);
        const totalPay = neededToCall + raise;
        if (curPlayer.chips < totalPay) return;
        curPlayer.chips -= totalPay;
        curPlayer.currentBet += totalPay;
        curPlayer.totalBet += totalPay;
        _state.pot += totalPay;
        _state.highestBet = curPlayer.currentBet;
        _state.lastRaiseAmount = raise;
        _state.hasRaiseInStage = true;
        curPlayer.hasActed = true;
        _resetOtherActed(curPlayer.id);
        if (window.Sound) Sound.playChipBet();
        break;
      }

      case 'half': { // 팟의 50% 레이즈
        const raise = Math.max(DEFAULT_ANTE, Math.floor(_state.pot * 0.5));
        const totalPay = neededToCall + raise;
        if (curPlayer.chips < totalPay) return;
        curPlayer.chips -= totalPay;
        curPlayer.currentBet += totalPay;
        curPlayer.totalBet += totalPay;
        _state.pot += totalPay;
        _state.highestBet = curPlayer.currentBet;
        _state.lastRaiseAmount = raise;
        _state.hasRaiseInStage = true;
        curPlayer.hasActed = true;
        _resetOtherActed(curPlayer.id);
        if (window.Sound) Sound.playChipBet();
        break;
      }

      case 'quarter': { // 팟의 25% 레이즈
        const raise = Math.max(DEFAULT_ANTE, Math.floor(_state.pot * 0.25));
        const totalPay = neededToCall + raise;
        if (curPlayer.chips < totalPay) return;
        curPlayer.chips -= totalPay;
        curPlayer.currentBet += totalPay;
        curPlayer.totalBet += totalPay;
        _state.pot += totalPay;
        _state.highestBet = curPlayer.currentBet;
        _state.lastRaiseAmount = raise;
        _state.hasRaiseInStage = true;
        curPlayer.hasActed = true;
        _resetOtherActed(curPlayer.id);
        if (window.Sound) Sound.playChipBet();
        break;
      }

      case 'allin': { // 올인
        if (curPlayer.chips <= 0) return;
        const pay = curPlayer.chips;
        curPlayer.chips = 0;
        curPlayer.currentBet += pay;
        curPlayer.totalBet += pay;
        _state.pot += pay;
        curPlayer.hasActed = true;
        if (curPlayer.currentBet > _state.highestBet) {
          _state.lastRaiseAmount = curPlayer.currentBet - _state.highestBet;
          _state.highestBet = curPlayer.currentBet;
          _state.hasRaiseInStage = true;
          _resetOtherActed(curPlayer.id);
        }
        if (window.Sound) Sound.playChipBet();
        break;
      }
    }

    _checkBettingStageComplete();
  }

  function _checkBettingStageComplete() {
    const active = _state.players.filter(p => !p.folded && !p.leftGame);

    // 1명만 남으면 즉시 기권승 정산
    if (active.length <= 1) {
      _showdownAndPayout();
      return;
    }

    // 모든 생존자가 최소 1회 행동했거나 올인 상태이며 베팅액이 일치하는지 검사
    const isStageDone = active.every(p => p.chips === 0 || (p.hasActed && p.currentBet === _state.highestBet));

    if (isStageDone) {
      if (_state.bettingStage === 1) {
        // 2차 스테이지로 진입: 2번째 카드 지급
        _state.bettingStage = 2;
        _state.highestBet = 0;
        _state.lastRaiseAmount = DEFAULT_ANTE;
        _state.hasRaiseInStage = false;
        _localRevealedIds = new Set();
        _state.players.forEach(p => {
          p.currentBet = 0;
          p.hasActed = false;
          if (!p.folded && !p.leftGame) {
            p.cards.push(_state.deck.pop());
          }
        });

        if (window.Sound) Sound.playHwatuDeal();

        // 2차 스테이지에서 칩이 남은 인원이 1명 이하(올인 대치)면 바로 쇼다운
        const actableCount = active.filter(p => p.chips > 0).length;
        if (actableCount <= 1) {
          _syncAndRender();
          _roundTransitionTimer = setTimeout(() => _showdownAndPayout(), 900);
          return;
        }

        _state.currentTurnIdx = _findNextActableIdx(_state.dealerIdx);
        _startTurnTimer();
        _syncAndRender();
      } else {
        _showdownAndPayout();
      }
    } else {
      _state.currentTurnIdx = _findNextActableIdx(_state.currentTurnIdx);
      _startTurnTimer();
      _syncAndRender();
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     6. 쇼다운 & 사이드 팟 공정 정산
     ═══════════════════════════════════════════════════════════════════ */
  function _settlePots(active) {
    const carry = _state.carryOverPot || 0;
    const totalContribs = _state.players.map(p => ({ player: p, rem: p.totalBet || 0 }));
    const tiers = [...new Set(totalContribs.filter(c => c.rem > 0).map(c => c.rem))].sort((a, b) => a - b);

    // 1. 이월 팟(carryOverPot)은 전체 최종 승자에게 지급
    if (carry > 0) {
      const mainRes = resolveShowdown(active);
      if (mainRes.winners.length > 0) {
        const share = Math.floor(carry / mainRes.winners.length);
        mainRes.winners.forEach((w, idx) => {
          const bonus = share + (idx === 0 ? (carry % mainRes.winners.length) : 0);
          w.chips += bonus;
          w.wonAmount += bonus;
          w.isWinner = true;
        });
      }
    }

    // 2. 이번 라운드 베팅액은 기여 티어별 사이드 팟으로 공정 분배
    let prevCap = 0;
    for (const cap of tiers) {
      const slice = cap - prevCap;
      if (slice <= 0) continue;

      let potSlice = 0;
      totalContribs.forEach(c => {
        if (c.rem > prevCap) {
          potSlice += Math.min(c.rem, cap) - prevCap;
        }
      });

      const eligible = active.filter(p => (p.totalBet || 0) >= cap);
      if (eligible.length > 0 && potSlice > 0) {
        const res = resolveShowdown(eligible);
        const wCount = res.winners.length;
        if (wCount > 0) {
          const share = Math.floor(potSlice / wCount);
          const rem = potSlice % wCount;
          res.winners.forEach((w, idx) => {
            const gain = share + (idx === 0 ? rem : 0);
            w.chips += gain;
            w.wonAmount += gain;
            w.isWinner = true;
          });
        }
      }
      prevCap = cap;
    }

    _state.carryOverPot = 0;
    _state.pot = 0;
  }

  function _showdownAndPayout() {
    clearInterval(_turnCountdownTimer);
    clearTimeout(_botTimer);
    _state.bettingStage = 3; // 쇼다운 모드

    const active = _state.players.filter(p => !p.folded);
    const result = resolveShowdown(active);

    if (result.isNagari) {
      // 구사 재경기: 현재 팟 전액 이월 & 생존자(올인 포함) 재경기 참여 표시
      _state.isNagari = true;
      _state.nagariReason = result.reason || '구사 재경기 (판돈 이월)';
      _state.carryOverPot = _state.pot;
      active.forEach(p => { p.inRematch = true; });
      if (window.Sound) Sound.playSeotdaRematch();
      _syncAndRender();

      _roundTransitionTimer = setTimeout(() => {
        if (_isHost && !_state.isGameOver) {
          _state.round++;
          _startNewRound();
        }
      }, 3600);
      return;
    }

    _state.showdownReason = result.reason || '';
    _settlePots(active);

    // 사운드 연출
    if (window.Sound && result.winners.length > 0) {
      const topWinner = result.winners[0];
      if (topWinner.cards.length >= 2) {
        const winHand = evaluateHand(topWinner.cards[0], topWinner.cards[1]);
        if (winHand.rank >= HAND_RANK.GWANG_13_18) {
          Sound.playSeotdaGwang();
        } else if (winHand.rank >= 70) {
          Sound.playSeotdaDdaeng();
        } else {
          Sound.playWin();
        }
      } else {
        Sound.playWin();
      }
    }

    _syncAndRender();

    // 4.5초 후 다음 라운드 진행
    _roundTransitionTimer = setTimeout(() => {
      if (_isHost && !_state.isGameOver) {
        _state.round++;
        _startNewRound();
      }
    }, 4500);
  }

  function _handleMatchOver(finalWinner, endMode, endReason) {
    clearInterval(_turnCountdownTimer);
    _turnCountdownTimer = null;
    clearTimeout(_botTimer);
    _botTimer = null;
    clearTimeout(_roundTransitionTimer);
    _roundTransitionTimer = null;
    _state.isGameOver = true;
    _state.winnerId = finalWinner ? String(finalWinner.id) : null;
    _state.endMode = endMode || '';
    _state.endReason = endReason || '';
    _syncAndRender();
    _scheduleGameOverCallback(endMode);
  }

  function _scheduleGameOverCallback(endMode) {
    if (_endResultScheduled || !_onResult) return;
    _endResultScheduled = true;
    const topPlayer = _state.players.filter(p => !p.leftGame && p.chips > 0)[0]
      || _state.players.filter(p => !p.leftGame)[0]
      || [..._state.players].sort((a, b) => b.chips - a.chips)[0];
    const winnerId = _state.winnerId || (topPlayer && topPlayer.id);
    const iWon = !!winnerId && String(winnerId) === String(_myId);
    const mode = endMode || _state.endMode || '';
    let reason = _state.endReason || undefined;
    if (!reason) {
      if (mode === 'quit') {
        reason = iWon ? '상대방이 그만두어 승리했어요!' : '게임을 그만두어 패배했어요.';
      } else if (mode === 'leave') {
        reason = iWon ? '상대방이 나가서 승리했어요!' : `${topPlayer ? topPlayer.name : '상대방'}님 승리!`;
      }
    }
    const delayMs = (mode === 'leave' || mode === 'quit') ? 700 : 1800;
    clearTimeout(_roundTransitionTimer);
    _roundTransitionTimer = setTimeout(() => {
      _roundTransitionTimer = null;
      if (_onResult) _onResult(iWon, reason);
    }, delayMs);
  }


  /* ═══════════════════════════════════════════════════════════════════
     7. AI 봇 두뇌 (사람처럼 자연스러운 심리전 & 가변 생각 시간)
     ═══════════════════════════════════════════════════════════════════ */
  function _startTurnTimer() {
    clearInterval(_turnCountdownTimer);
    _turnCountdownTimer = null;
    clearTimeout(_botTimer);
    _botTimer = null;

    _turnTimeLeft = 15;
    _state.turnTimeLeft = _turnTimeLeft;
    _state.turnSeq = (_state.turnSeq || 0) + 1;
    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer || curPlayer.folded || curPlayer.leftGame || _state.isGameOver) return;

    _updateTurnLabel();

    // 봇인 경우 사람처럼 상황별 고민 시간(Thinking Time) 후 행동
    if (!_isDevMode && curPlayer.isBot && _isHost) {
      const needed = _state.highestBet - curPlayer.currentBet;
      let thinkDelay = 1000 + Math.random() * 800; // 기본 1.0~1.8초

      // 큰 판돈(따당/하프/올인)을 맞닥뜨렸을 때 깊은 고민 (2.0~3.2초)
      if (needed >= curPlayer.chips * 0.4 || needed >= DEFAULT_ANTE * 4) {
        thinkDelay = 1800 + Math.random() * 1200;
      } else if (needed === 0) {
        // 평화로운 체크/선 턴일 때 빠른 판단 (0.8~1.4초)
        thinkDelay = 800 + Math.random() * 600;
      }

      _botTimer = setTimeout(() => {
        _executeBotDecision(curPlayer);
      }, thinkDelay);
      return;
    }

    // 타이머 인터벌 (호스트가 시간 경과 및 타임아웃 권한 보유)
    _turnCountdownTimer = setInterval(() => {
      if (_state.isGameOver || _state.bettingStage >= 3) {
        clearInterval(_turnCountdownTimer);
        _turnCountdownTimer = null;
        return;
      }
      _turnTimeLeft = Math.max(0, _turnTimeLeft - 1);
      _state.turnTimeLeft = _turnTimeLeft;
      _updateTurnLabel();
      if (_turnTimeLeft <= 0) {
        clearInterval(_turnCountdownTimer);
        _turnCountdownTimer = null;
        const needed = _state.highestBet - curPlayer.currentBet;
        const autoAct = (needed === 0) ? 'check' : 'fold';
        if (_isHost) {
          handleBetAction(autoAct, curPlayer.id);
        } else if (String(curPlayer.id) === String(_myId)) {
          _sendP2PAction(autoAct);
        }
      }
    }, 1000);
  }

  function _startGuestDisplayTimer() {
    clearInterval(_turnCountdownTimer);
    _turnCountdownTimer = null;
    if (_state.isGameOver || _state.bettingStage >= 3) return;
    _turnCountdownTimer = setInterval(() => {
      if (_state.isGameOver || _state.bettingStage >= 3) {
        clearInterval(_turnCountdownTimer);
        _turnCountdownTimer = null;
        return;
      }
      if (_turnTimeLeft > 0) {
        _turnTimeLeft--;
        _updateTurnLabel();
      }
    }, 1000);
  }

  function _executeBotDecision(bot) {
    const needed = _state.highestBet - bot.currentBet;
    const cards = bot.cards;

    // 봇 성향 (라운드별 개성: aggressive, tight, bluffer, trapper)
    if (!bot.personality) {
      const personalities = ['aggressive', 'tight', 'bluffer', 'trapper', 'normal'];
      bot.personality = personalities[Math.floor(Math.random() * personalities.length)];
    }

    // 패 강도 평가
    let rank = 15;
    if (cards.length >= 2) {
      rank = evaluateHand(cards[0], cards[1]).rank;
    } else if (cards.length === 1) {
      if (cards[0].type === 'gwang') rank = 65;
      else if (cards[0].month === 10 || cards[0].month === 1) rank = 50;
      else if (cards[0].type === 'yul') rank = 35;
      else rank = 20;
    }

    // 1. 슬로우 플레이(트랩): 아주 강한 패(광땡, 장땡, 알리)를 쥐었을 때 1차전에서는 일부러 체크/콜로 유인
    if (bot.personality === 'trapper' && rank >= 65 && _state.bettingStage === 1) {
      if (needed === 0) {
        handleBetAction('check', bot.id);
      } else {
        handleBetAction('call', bot.id);
      }
      return;
    }

    // 2. 블러핑(허풍): 약한 패(rank < 30)임에도 판을 흔듦
    const canBluff = (bot.personality === 'bluffer' || Math.random() < 0.12) && _state.pot <= bot.chips * 0.4;
    if (canBluff && rank < 30) {
      if (needed === 0) {
        if (!_state.hasRaiseInStage && Math.random() < 0.45 && bot.chips >= DEFAULT_ANTE) handleBetAction('ping', bot.id);
        else if (Math.random() < 0.5 && bot.chips >= Math.max(DEFAULT_ANTE, Math.floor(_state.pot * 0.5))) handleBetAction('half', bot.id);
        else handleBetAction('check', bot.id);
      } else if (needed <= bot.chips * 0.25) {
        if (Math.random() < 0.45 && bot.chips >= needed + Math.max(DEFAULT_ANTE, _state.lastRaiseAmount * 2)) handleBetAction('dadang', bot.id);
        else handleBetAction('call', bot.id);
      } else {
        handleBetAction('fold', bot.id);
      }
      return;
    }

    // 3. 초강력 패 (광땡, 땡 70점 이상)
    if (rank >= 70) {
      const halfPay = needed + Math.max(DEFAULT_ANTE, Math.floor(_state.pot * 0.5));
      const dadangPay = needed + Math.max(DEFAULT_ANTE, _state.lastRaiseAmount * 2);
      if (bot.chips >= halfPay && Math.random() < 0.45) {
        handleBetAction('half', bot.id);
      } else if (bot.chips >= dadangPay && Math.random() < 0.7) {
        handleBetAction('dadang', bot.id);
      } else if (needed > 0) {
        handleBetAction('call', bot.id);
      } else if (!_state.hasRaiseInStage && bot.chips >= DEFAULT_ANTE) {
        handleBetAction('ping', bot.id);
      } else {
        handleBetAction('check', bot.id);
      }
      return;
    }

    // 4. 중상급 패 (알리, 독사, 구삥, 장삥, 7~9끗, rank 40~69)
    if (rank >= 40) {
      if (needed === 0) {
        if (!_state.hasRaiseInStage && Math.random() < 0.55 && bot.chips >= DEFAULT_ANTE) handleBetAction('ping', bot.id);
        else handleBetAction('check', bot.id);
      } else if (needed <= bot.chips * 0.35) {
        const dadangPay = needed + Math.max(DEFAULT_ANTE, _state.lastRaiseAmount * 2);
        if (Math.random() < 0.25 && bot.chips >= dadangPay) {
          handleBetAction('dadang', bot.id);
        } else {
          handleBetAction('call', bot.id);
        }
      } else {
        if (bot.personality === 'tight' || Math.random() < 0.5) {
          handleBetAction('fold', bot.id);
        } else {
          handleBetAction('call', bot.id);
        }
      }
      return;
    }

    // 5. 약한 패 (1~4끗, 망통, rank < 40)
    if (needed === 0) {
      handleBetAction('check', bot.id);
    } else if (needed <= DEFAULT_ANTE && Math.random() < 0.4) {
      // 앤티 정도의 적은 판돈은 가볍게 콜
      handleBetAction('call', bot.id);
    } else {
      // 그 외는 자연스럽게 다이
      handleBetAction('fold', bot.id);
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     8. 템플릿 렌더링 & UI 뷰
     ═══════════════════════════════════════════════════════════════════ */
  function _renderTemplate() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="seotda-container">
        <!-- 1. 상단 HUD 바 (단일 턴 인디케이터 & 족보 가이드 버튼 · 통일 규격) -->
        <div class="seotda-top-bar game-hud-bar">
          <div class="turn-indicator" id="seotda-turn-indicator">
            <span class="turn-label" id="seotda-turn-label">
              <i class="fa-solid fa-scroll"></i>
              <span id="seotda-turn-text">섯다 시작 준비 중...</span>
            </span>
          </div>
          <div class="seotda-top-actions game-hud-group">
            <button type="button" class="btn-hud-action" id="btn-seotda-rules">
              <i class="fa-solid fa-book-open"></i> <span>족보표</span>
            </button>
            <button type="button" class="btn-game-resign" id="btn-seotda-quit" title="섯다 그만하기">
              <i class="fa-regular fa-flag"></i> <span>그만하기</span>
            </button>
          </div>
        </div>

        <!-- 2. 중앙 카지노 그린 모포 테이블 (상단 상대 좌석, 중앙 팟, 하단 내 좌석으로 쾌적하게 3단 분리) -->
        <div class="seotda-table-mat custom-scroll">
          <!-- 타 플레이어 좌석 (상단 가로 전개) -->
          <div class="seotda-opponents-row" id="seotda-opponents-row"></div>

          <!-- 중앙 팟 (Pot) 영역 -->
          <div class="seotda-center-pot">
            <div class="seotda-round-pill" id="seotda-round-pill">ROUND 1</div>
            <div class="seotda-pot-box">
              <i class="fa-solid fa-coins pot-coin-icon"></i>
              <div class="pot-info">
                <span class="pot-label">현재 판돈</span>
                <strong class="pot-amount" id="seotda-pot-amount">0</strong>
              </div>
            </div>
            <div class="seotda-status-msg" id="seotda-status-msg"></div>
          </div>

          <!-- 내 좌석 (하단 중앙) -->
          <div class="seotda-my-seat" id="seotda-my-seat">
            <div class="seotda-my-cards-wrap" id="seotda-my-cards-wrap"></div>
            <div class="seotda-my-hand-badge" id="seotda-my-hand-badge"></div>
            <div class="seotda-my-info-bar" id="seotda-my-info-bar"></div>
          </div>
        </div>

        <!-- 3. 하단 베팅 컨트롤 패널 (실제 섯다 게임 스타일 액션 & 금액 서브텍스트) -->
        <div class="seotda-bet-controls" id="seotda-bet-controls">
          <button type="button" class="btn-bet-act btn-bet-fold" data-act="fold">
            <span class="btn-bet-main"><i class="fa-solid fa-flag"></i> 다이</span>
            <span class="btn-bet-sub" id="sub-fold">기권</span>
          </button>
          <button type="button" class="btn-bet-act btn-bet-check" data-act="check">
            <span class="btn-bet-main"><i class="fa-solid fa-check"></i> 체크</span>
            <span class="btn-bet-sub" id="sub-check">통과</span>
          </button>
          <button type="button" class="btn-bet-act btn-bet-call" data-act="call">
            <span class="btn-bet-main"><i class="fa-solid fa-hand-holding-dollar"></i> 콜</span>
            <span class="btn-bet-sub" id="sub-call">0</span>
          </button>
          <button type="button" class="btn-bet-act btn-bet-ping" data-act="ping">
            <span class="btn-bet-main"><i class="fa-solid fa-arrow-up"></i> 삥</span>
            <span class="btn-bet-sub" id="sub-ping">+100</span>
          </button>
          <button type="button" class="btn-bet-act btn-bet-dadang" data-act="dadang">
            <span class="btn-bet-main"><i class="fa-solid fa-angles-up"></i> 따당</span>
            <span class="btn-bet-sub" id="sub-dadang">+200</span>
          </button>
          <button type="button" class="btn-bet-act btn-bet-quarter" data-act="quarter">
            <span class="btn-bet-main"><i class="fa-solid fa-chart-pie"></i> 쿼터</span>
            <span class="btn-bet-sub" id="sub-quarter">+25%</span>
          </button>
          <button type="button" class="btn-bet-act btn-bet-half" data-act="half">
            <span class="btn-bet-main"><i class="fa-solid fa-circle-half-stroke"></i> 하프</span>
            <span class="btn-bet-sub" id="sub-half">+50%</span>
          </button>
          <button type="button" class="btn-bet-act btn-bet-allin" data-act="allin">
            <span class="btn-bet-main"><i class="fa-solid fa-fire"></i> 올인</span>
            <span class="btn-bet-sub" id="sub-allin">전액</span>
          </button>
        </div>

        <!-- 4. 족보 가이드 모달 팝업 -->
        <div class="seotda-rules-modal hidden" id="seotda-rules-modal">
          <div class="seotda-rules-content card">
            <div class="rules-header">
              <h3><i class="fa-solid fa-book-bookmark" style="color:var(--green);"></i> 섯다 족보표</h3>
              <button type="button" class="btn-icon sm" id="btn-close-seotda-rules"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="rules-body custom-scroll">
              <div class="rule-tier tier-gold">
                <strong>1. 광땡</strong>
                <p>38광땡 &gt; 18광땡 / 13광땡</p>
              </div>
              <div class="rule-tier tier-purple">
                <strong>2. 땡</strong>
                <p>장땡(10땡) &gt; 9땡 &gt; ... &gt; 1땡</p>
              </div>
              <div class="rule-tier tier-blue">
                <strong>3. 중간 족보</strong>
                <p>알리(1·2) &gt; 독사(1·4) &gt; 구삥(1·9) &gt; 장삥(1·10) &gt; 장사(4·10) &gt; 세륙(4·6)</p>
              </div>
              <div class="rule-tier tier-green">
                <strong>4. 끗</strong>
                <p>갑오(9끗) &gt; 8끗 &gt; ... &gt; 1끗 &gt; 망통(0끗)</p>
              </div>
              <div class="rule-tier tier-red">
                <strong>5. 특수패</strong>
                <p>• <strong>암행어사(4열+7열)</strong>: 13·18광땡 제압 (기본 1끗)</p>
                <p>• <strong>땡잡이(3광+7열)</strong>: 1~9땡 제압 (기본 망통)</p>
                <p>• <strong>멍텅구리 구사(4열+9열)</strong>: 광땡 없으면 재경기</p>
                <p>• <strong>구사(4+9)</strong>: 알리 이하일 때 재경기</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    // 족보표 토글 리스너 (배경 클릭 닫기 포함)
    const rulesBtn = document.getElementById('btn-seotda-rules');
    const rulesModal = document.getElementById('seotda-rules-modal');
    const closeRulesBtn = document.getElementById('btn-close-seotda-rules');
    if (rulesBtn && rulesModal) {
      rulesBtn.addEventListener('click', () => rulesModal.classList.remove('hidden'));
      rulesModal.addEventListener('click', (e) => {
        if (e.target === rulesModal) rulesModal.classList.add('hidden');
      });
    }
    if (closeRulesBtn && rulesModal) {
      closeRulesBtn.addEventListener('click', () => rulesModal.classList.add('hidden'));
    }

    // 그만하기 버튼 리스너 (관전자 숨김)
    const quitBtn = document.getElementById('btn-seotda-quit');
    if (quitBtn) {
      const isSpectator = !_isDevMode && (!!(_context && _context.isSpectator) || !_state.players.some(p => String(p.id) === String(_myId)));
      if (isSpectator) {
        quitBtn.classList.add('hidden');
      } else {
        quitBtn.addEventListener('click', async () => {
          if (_state.isGameOver) return;
          const ok = window.showConfirmDialog ? await window.showConfirmDialog({
            title: '섯다 그만하기',
            message: '지금 섯다를 그만두시겠습니까? 2인 대결에서는 상대방의 승리로 종료됩니다.',
            confirmText: '그만하기',
            cancelText: '취소',
            icon: 'fa-regular fa-flag',
            isDanger: true
          }) : confirm('정말로 그만두시겠습니까?');
          if (!ok || _state.isGameOver) return;
          if (_isHost) {
            const actorId = _isDevMode
              ? (_state.players[_state.currentTurnIdx]?.id || _myId)
              : _myId;
            _handlePlayerQuit(actorId);
          } else if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
            P2P.send({ type: 'seotda_quit', playerId: _myId });
          }
        });
      }
    }

    // 베팅 버튼 리스너 (게스트는 호스트로만 전송해 턴/덱 불일치 방지)
    _container.querySelectorAll('.btn-bet-act').forEach(btn => {
      btn.addEventListener('click', () => {
        if (_pendingActionLock) return;
        const act = btn.dataset.act;
        if (_isHost) {
          const actorId = _isDevMode
            ? (_state.players[_state.currentTurnIdx]?.id || _myId)
            : _myId;
          handleBetAction(act, actorId);
        } else {
          _pendingActionLock = true;
          _updateBetControls();
          _sendP2PAction(act);
        }
      });
    });
  }

  function _getViewPlayer() {
    if (_isDevMode && _state.bettingStage < 3) {
      const cur = _state.players[_state.currentTurnIdx];
      if (cur && !cur.folded) return cur;
    }
    return _state.players.find(p => String(p.id) === String(_myId)) || null;
  }

  function _sendP2PAction(action) {
    if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({
        type: 'seotda_action',
        action: action,
        playerId: _myId
      });
    }
  }

  function _safeAvatarIcon(icon) {
    if (window.ArcadeSanitize && window.ArcadeSanitize.avatarIcon) {
      return window.ArcadeSanitize.avatarIcon(icon, 'fa-solid fa-user');
    }
    const s = String(icon || '').trim();
    return /^(?:ga-avatar ga-av-[a-z0-9-]{1,24}|fa-(?:solid|regular) fa-[a-z0-9-]{1,24})$/.test(s) ? s : 'fa-solid fa-user';
  }

  function _maskStateForPeer(state, viewerPeerId) {
    const cloned = JSON.parse(JSON.stringify(state));
    cloned.deck = [];
    const stage = Number(cloned.bettingStage) || 0;
    const vid = String(viewerPeerId || '');
    if (Array.isArray(cloned.players)) {
      cloned.players = cloned.players.map(p => {
        if (!p || !Array.isArray(p.cards)) return p;
        const isRecipient = vid && String(p.id) === vid;
        const isPublicShowdown = stage === 3 && !p.folded;
        if (!isRecipient && !isPublicShowdown) {
          p.cards = p.cards.map(() => ({ id: 'hidden', name: '뒷면', img: CARD_BACK_IMG }));
        }
        return p;
      });
    }
    return cloned;
  }

  function _syncAndRender() {
    if (!_container) return;

    // 1. 라운드 및 팟 갱신
    const roundPill = document.getElementById('seotda-round-pill');
    if (roundPill) roundPill.textContent = `ROUND ${_state.round}`;

    const potEl = document.getElementById('seotda-pot-amount');
    if (potEl) potEl.textContent = _state.pot.toLocaleString() + ' 칩';

    const statusMsgEl = document.getElementById('seotda-status-msg');
    if (statusMsgEl) {
      if (_state.isNagari) {
        statusMsgEl.innerHTML = `<span class="status-nagari"><i class="fa-solid fa-rotate-left"></i> ${_escapeHtml(_state.nagariReason || '구사 · 재경기 (판돈 이월)')}</span>`;
      } else if (_state.bettingStage === 3) {
        statusMsgEl.innerHTML = `<span class="status-showdown">${_escapeHtml(_state.showdownReason || '패 공개')}</span>`;
      } else {
        statusMsgEl.textContent = `${_state.bettingStage}차 베팅`;
      }
    }

    // 2. 상대방 좌석 렌더링
    const viewPlayer = _getViewPlayer();
    const viewId = viewPlayer ? String(viewPlayer.id) : String(_myId);
    const oppRow = document.getElementById('seotda-opponents-row');
    if (oppRow) {
      const opps = _state.players.filter(p => String(p.id) !== viewId);
      oppRow.innerHTML = opps.map(p => {
        const isCur = String(p.id) === String(_state.players[_state.currentTurnIdx]?.id) && _state.bettingStage < 3;
        const cardHtml = p.cards.map(c => {
          const isShow = _state.bettingStage === 3 && !p.folded;
          const imgSrc = isShow ? c.img : CARD_BACK_IMG;
          return `<div class="seotda-card-mini ${isShow ? 'open' : ''}"><img src="${imgSrc}" alt="card" /></div>`;
        }).join('');

        let handBadge = '';
        if (_state.bettingStage === 3 && !p.folded && p.cards.length >= 2) {
          const evalR = evaluateHand(p.cards[0], p.cards[1]);
          handBadge = `<div class="opp-hand-badge ${p.isWinner ? 'is-winner' : ''}">${evalR.name}${p.isWinner && p.wonAmount > 0 ? ` +${p.wonAmount.toLocaleString()}` : ''}</div>`;
        } else if (_state.bettingStage === 3 && p.isWinner) {
          handBadge = `<div class="opp-hand-badge is-winner">승리 +${(p.wonAmount || 0).toLocaleString()}</div>`;
        }

        return `
          <div class="seotda-opp-seat ${p.folded ? 'folded' : ''} ${isCur ? 'active-turn' : ''} ${p.isWinner ? 'is-winner' : ''}">
            <div class="opp-avatar"><i class="${_safeAvatarIcon(p.avatarIcon)}"></i></div>
            <div class="opp-name">${_escapeHtml(p.name)}</div>
            <div class="opp-cards">${cardHtml}</div>
            ${handBadge}
            <div class="opp-chips"><i class="fa-solid fa-coins"></i> ${p.chips.toLocaleString()}</div>
            <div class="opp-bet-pill">${p.folded ? '다이' : (p.chips === 0 && _state.bettingStage < 3 ? '올인' : `베팅 ${p.currentBet.toLocaleString()}`)}</div>
          </div>
        `;
      }).join('');
    }

    // 3. 내 좌석 렌더링 (관전자면 패를 숨기고 관전 안내 표시)
    const me = viewPlayer;
    if (!me) {
      const myCardsWrap = document.getElementById('seotda-my-cards-wrap');
      if (myCardsWrap) myCardsWrap.innerHTML = '';
      const handBadgeEl = document.getElementById('seotda-my-hand-badge');
      if (handBadgeEl) handBadgeEl.innerHTML = '<span class="my-rank-tag"><i class="fa-solid fa-eye"></i> 관전 중 (패 공개 시 확인 가능)</span>';
      const myInfoBar = document.getElementById('seotda-my-info-bar');
      if (myInfoBar) myInfoBar.innerHTML = '';
    }
    if (me) {
      const canSeeSecondCard = _localRevealedIds.has(String(me.id)) || _state.bettingStage === 3 || me.folded;
      const myCardsWrap = document.getElementById('seotda-my-cards-wrap');
      if (myCardsWrap) {
        myCardsWrap.innerHTML = me.cards.map((c, idx) => {
          const isPeek = idx === 1 && !canSeeSecondCard;
          const imgSrc = isPeek ? CARD_BACK_IMG : c.img;
          return `
            <div class="seotda-hwatu-card ${isPeek ? 'card-peeking' : 'card-open'}" data-card-idx="${idx}">
              <img src="${imgSrc}" alt="${isPeek ? '뒷면' : c.name}" />
              ${isPeek ? '<span class="peeking-hint">탭하여 확인</span>' : ''}
            </div>
          `;
        }).join('');

        // 카드 쪼기/오픈 클릭 이벤트 (로컬 상태만 변경)
        myCardsWrap.querySelectorAll('.card-peeking').forEach(cardEl => {
          cardEl.addEventListener('click', () => {
            _localRevealedIds.add(String(me.id));
            _localRevealedRound = _state.round;
            if (window.Sound) Sound.playHwatuSnap();
            _syncAndRender();
          });
        });
      }

      // 내 족보 배지 (2번째 패 확인 전 스포일러 방지)
      const handBadgeEl = document.getElementById('seotda-my-hand-badge');
      if (handBadgeEl) {
        if (me.cards.length >= 2) {
          if (canSeeSecondCard) {
            const evalR = evaluateHand(me.cards[0], me.cards[1]);
            const winSuffix = (_state.bettingStage === 3 && me.isWinner && me.wonAmount > 0)
              ? ` · +${me.wonAmount.toLocaleString()}`
              : '';
            handBadgeEl.innerHTML = `<span class="my-rank-tag ${evalR.rank >= 70 || me.isWinner ? 'tag-gold' : ''}">${evalR.name} (${evalR.desc})${winSuffix}</span>`;
          } else {
            handBadgeEl.innerHTML = `<span class="my-rank-tag">두 번째 패를 눌러 확인하세요</span>`;
          }
        } else if (me.cards.length === 1) {
          handBadgeEl.innerHTML = `<span class="my-rank-tag">첫 패: ${me.cards[0].name}</span>`;
        } else {
          handBadgeEl.innerHTML = '';
        }
      }

      // 내 정보 바
      const myInfoBar = document.getElementById('seotda-my-info-bar');
      if (myInfoBar) {
        const ownerPill = _isDevMode
          ? `<div class="my-meta-pill"><i class="${_safeAvatarIcon(me.avatarIcon)}"></i> <strong>${_escapeHtml(me.name)}</strong></div>`
          : '';
        myInfoBar.innerHTML = `
          ${ownerPill}
          <div class="my-meta-pill"><i class="fa-solid fa-coins"></i> 보유: <strong>${me.chips.toLocaleString()}</strong></div>
          <div class="my-meta-pill"><i class="fa-solid fa-circle-dollar-to-slot"></i> 총 베팅: <strong>${me.totalBet.toLocaleString()}</strong></div>
        `;
      }
    }

    // 4. 베팅 버튼 활성화 상태 갱신
    _updateBetControls();
    _updateTurnLabel();

    // 5. 호스트면 수신자별 비공개 패 마스킹 후 전송 (봇 및 타인 패 유출 방지)
    if (_isHost && !_isDevMode && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      const peerIds = typeof P2P.getAuthorizedPeers === 'function'
        ? P2P.getAuthorizedPeers()
        : _state.players.filter(p => !p.isHost && !p.isBot && p.id).map(p => p.id);
      peerIds.forEach(peerId => {
        if (!peerId) return;
        P2P.send({
          type: 'seotda_sync',
          state: _maskStateForPeer(_state, peerId)
        }, peerId);
      });
    }
  }

  function _updateBetControls() {
    const curPlayer = _state.players[_state.currentTurnIdx];
    const isMyTurn = !_pendingActionLock && curPlayer && (_isDevMode || String(curPlayer.id) === String(_myId)) && !curPlayer.folded && _state.bettingStage < 3;

    const controls = document.getElementById('seotda-bet-controls');
    if (!controls) return;

    if (!isMyTurn) {
      controls.classList.add('controls-disabled');
      return;
    }
    controls.classList.remove('controls-disabled');

    const me = curPlayer;
    const needed = Math.max(0, _state.highestBet - me.currentBet);

    // 1. 각 베팅별 필요 금액 산출
    const dadangRaise = Math.max(DEFAULT_ANTE, _state.lastRaiseAmount * 2);
    const dadangPay = needed + dadangRaise;

    const quarterRaise = Math.max(DEFAULT_ANTE, Math.floor(_state.pot * 0.25));
    const quarterPay = needed + quarterRaise;

    const halfRaise = Math.max(DEFAULT_ANTE, Math.floor(_state.pot * 0.5));
    const halfPay = needed + halfRaise;

    // 2. 버튼 서브텍스트 실시간 갱신
    const subCheck = document.getElementById('sub-check');
    if (subCheck) subCheck.textContent = needed === 0 ? '통과' : '불가';

    const subCall = document.getElementById('sub-call');
    if (subCall) subCall.textContent = needed > 0 ? `+${needed.toLocaleString()}` : '-';

    const subPing = document.getElementById('sub-ping');
    if (subPing) subPing.textContent = (!(_state.hasRaiseInStage) && needed === 0) ? `+${DEFAULT_ANTE.toLocaleString()}` : '불가';

    const subDadang = document.getElementById('sub-dadang');
    if (subDadang) subDadang.textContent = `+${dadangPay.toLocaleString()}`;

    const subQuarter = document.getElementById('sub-quarter');
    if (subQuarter) subQuarter.textContent = `+${quarterPay.toLocaleString()}`;

    const subHalf = document.getElementById('sub-half');
    if (subHalf) subHalf.textContent = `+${halfPay.toLocaleString()}`;

    const subAllin = document.getElementById('sub-allin');
    if (subAllin) subAllin.textContent = `${me.chips.toLocaleString()}`;

    // 3. 버튼 활성화 / 비활성화 처리
    const btnCheck = controls.querySelector('.btn-bet-check');
    if (btnCheck) btnCheck.disabled = needed > 0;

    const btnCall = controls.querySelector('.btn-bet-call');
    if (btnCall) btnCall.disabled = needed <= 0;

    const btnPing = controls.querySelector('.btn-bet-ping');
    if (btnPing) btnPing.disabled = needed > 0 || _state.hasRaiseInStage || me.chips < DEFAULT_ANTE;

    const btnDadang = controls.querySelector('.btn-bet-dadang');
    if (btnDadang) btnDadang.disabled = me.chips < dadangPay;

    const btnQuarter = controls.querySelector('.btn-bet-quarter');
    if (btnQuarter) btnQuarter.disabled = me.chips < quarterPay;

    const btnHalf = controls.querySelector('.btn-bet-half');
    if (btnHalf) btnHalf.disabled = me.chips < halfPay;

    const btnAllin = controls.querySelector('.btn-bet-allin');
    if (btnAllin) btnAllin.disabled = me.chips <= 0;
  }

  function _updateTurnLabel() {
    const turnLabelEl = document.getElementById('seotda-turn-label');
    const turnTextEl  = document.getElementById('seotda-turn-text');

    if (_state.bettingStage === 3 || _state.isGameOver) {
      if (window.App && typeof window.App.updateInGameTurn === 'function') {
        window.App.updateInGameTurn(null);
      }
      if (turnLabelEl) turnLabelEl.className = 'turn-label';
      if (turnTextEl) turnTextEl.textContent = _state.isGameOver ? '경기 종료' : '쇼다운 결과 확인 중';
      return;
    }

    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer) return;

    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(curPlayer.id);
    }

    if (!turnTextEl) return;
    const isMyTurn = String(curPlayer.id) === String(_myId);
    if (turnLabelEl) {
      turnLabelEl.className = 'turn-label ' + ((_isDevMode || isMyTurn) ? 'my-turn' : 'opp-turn');
    }
    turnTextEl.textContent = isMyTurn
      ? `내 턴 (${_turnTimeLeft}초)`
      : (_isDevMode ? `${curPlayer.name} 턴 (${_turnTimeLeft}초)` : `${curPlayer.name} 님의 턴 (${_turnTimeLeft}초)`);
  }

  /* ═══════════════════════════════════════════════════════════════════
     9. P2P 수신 처리 & 스냅샷
     ═══════════════════════════════════════════════════════════════════ */
  function _onP2PMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;

    if (data.type === 'seotda_action') {
      if (_isHost) {
        const verifiedActor = (senderId && senderId !== 'host') ? senderId : data.playerId;
        handleBetAction(data.action, verifiedActor);
      }
    } else if (data.type === 'seotda_quit') {
      if (_isHost && !_state.isGameOver) {
        const verifiedActor = (senderId && senderId !== 'host') ? senderId : data.playerId;
        if (_state.players.some(p => String(p.id) === String(verifiedActor))) {
          _handlePlayerQuit(verifiedActor);
        }
      }
    } else if (data.type === 'seotda_sync') {
      if (!_isHost && data.state) {
        const prevRound = _state.round;
        const prevStage = _state.bettingStage;
        _state = data.state;
        _pendingActionLock = false;
        _turnTimeLeft = (typeof _state.turnTimeLeft === 'number' && Number.isFinite(_state.turnTimeLeft))
          ? Math.max(0, Math.floor(_state.turnTimeLeft))
          : 15;
        if (_state.round !== prevRound || _state.bettingStage === 1 || (prevStage === 1 && _state.bettingStage === 2)) {
          _localRevealedIds = new Set();
          _localRevealedRound = _state.round;
        }
        _syncAndRender();
        if (_state.isGameOver) {
          clearInterval(_turnCountdownTimer);
          _turnCountdownTimer = null;
          clearTimeout(_botTimer);
          _botTimer = null;
          _scheduleGameOverCallback(_state.endMode);
        } else if (_state.bettingStage < 3) {
          _startGuestDisplayTimer();
        } else {
          clearInterval(_turnCountdownTimer);
          _turnCountdownTimer = null;
        }
      }
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (!_isHost) return;
    _state.turnTimeLeft = _turnTimeLeft;
    if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({
        type: 'seotda_sync',
        state: _maskStateForPeer(_state, targetPeerId)
      }, targetPeerId);
    }
  }

  function _handlePlayerQuit(playerId) {
    removePlayer(playerId, 'quit');
  }

  function removePlayer(playerId, mode) {
    if (_state.isGameOver) return;
    const pIdx = _state.players.findIndex(x => String(x.id) === String(playerId));
    if (pIdx === -1) return;
    const p = _state.players[pIdx];
    if (p.leftGame) return;

    const wasCurrentTurn = (pIdx === _state.currentTurnIdx);
    const leaveMode = mode || 'leave';
    p.leftGame = true;
    p.folded = true;
    p.hasActed = true;
    p.inRematch = false;
    p.chips = 0;

    const remaining = _state.players.filter(x => !x.leftGame);
    const survivors = _state.players.filter(x => !x.leftGame && (x.chips > 0 || !x.folded || x.inRematch));

    if (remaining.length <= 1 || survivors.length <= 1) {
      const winner = survivors[0] || remaining[0] || null;
      if (_isHost) {
        _handleMatchOver(winner, leaveMode);
      } else {
        clearInterval(_turnCountdownTimer);
        _turnCountdownTimer = null;
        clearTimeout(_botTimer);
        _botTimer = null;
        clearTimeout(_roundTransitionTimer);
        _roundTransitionTimer = null;
        _state.isGameOver = true;
        _state.winnerId = winner ? String(winner.id) : null;
        _state.endMode = leaveMode;
        _syncAndRender();
        _scheduleGameOverCallback(leaveMode);
      }
      return;
    }

    // 3인 이상: 남은 인원이 2명 이상이면 퇴장자만 제외하고 게임 계속 진행
    if (_isHost && _state.bettingStage < 3) {
      const active = _state.players.filter(x => !x.folded && !x.leftGame);
      if (active.length <= 1) {
        _showdownAndPayout();
        return;
      }
      if (wasCurrentTurn) {
        clearInterval(_turnCountdownTimer);
        _turnCountdownTimer = null;
        clearTimeout(_botTimer);
        _botTimer = null;
        _checkBettingStageComplete();
      } else {
        const isStageDone = active.every(x => x.chips === 0 || (x.hasActed && x.currentBet === _state.highestBet));
        if (isStageDone) {
          _checkBettingStageComplete();
        } else {
          _state.turnTimeLeft = _turnTimeLeft;
          _syncAndRender();
        }
      }
    } else if (!_isHost) {
      _syncAndRender();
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
