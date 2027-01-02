/**
 * twentyq.js - 스무고개 (Twenty Questions) GachiStage (.g.W.twentyq) 실시간 P2P 멀티플레이 게임
 * - 상단 알약 제거, 20줄 번호 목록(1~20)에 질문과 O / X / ? / 정답을 기록
 * - 출제자 비밀 정답은 호스트/출제자 로컬에만 보관하며 추측자에게 절대 전송하지 않음
 * - PC 좌측 참가자 · 정중앙 20줄 판 · 우측 무경계 채팅, 모바일 1열 무스크롤(목록 내부 스크롤)
 */
const TwentyQGame = (() => {
  'use strict';

  const MAX_QUESTIONS = 20;
  const SET_ANSWER_TIME = 60;
  const ASK_TIME = 45;
  const ANSWER_TIME = 30;

  const CATEGORIES = ['자유', '사물', '동물', '음식', '장소', '직업', '인물', '영화/만화', '스포츠'];

  const FALLBACK_ANSWERS = [
    { category: '동물', word: '펭귄' },
    { category: '동물', word: '카피바라' },
    { category: '동물', word: '코끼리' },
    { category: '동물', word: '돌고래' },
    { category: '동물', word: '판다' },
    { category: '음식', word: '떡볶이' },
    { category: '음식', word: '김치찌개' },
    { category: '음식', word: '피자' },
    { category: '음식', word: '초밥' },
    { category: '음식', word: '붕어빵' },
    { category: '사물', word: '칫솔' },
    { category: '사물', word: '우산' },
    { category: '사물', word: '스마트폰' },
    { category: '사물', word: '선풍기' },
    { category: '사물', word: '가위' },
    { category: '장소', word: '도서관' },
    { category: '장소', word: '놀이공원' },
    { category: '장소', word: '공항' },
    { category: '장소', word: '영화관' },
    { category: '직업', word: '소방관' },
    { category: '직업', word: '요리사' },
    { category: '직업', word: '우주비행사' },
    { category: '스포츠', word: '배드민턴' },
    { category: '스포츠', word: '탁구' },
    { category: '스포츠', word: '볼링' }
  ];

  const VERDICT_DISPLAY = {
    O:       { mark: 'O',   cls: 'o' },
    X:       { mark: 'X',   cls: 'x' },
    Q:       { mark: '?',   cls: 'q' },
    CORRECT: { mark: '정답', cls: 'ok' },
    WRONG:   { mark: 'X',   cls: 'x' },
    TIMEOUT: { mark: '패스', cls: 'q' }
  };

  let _container = null;
  let _onResult = null;
  let _context = null;
  let _stageEl = null;

  let isHost = false;
  let myId = '';
  let players = [];
  let round = 1;
  let totalRounds = 3;
  let setterIdx = 0;
  let scores = {};

  // phase: 'setting' | 'asking' | 'answering' | 'round_end' | 'game_over'
  let phase = 'setting';
  let secretAnswer = '';      // 호스트 메모리 & 출제자 본인 로컬에만 보관 (추측자 미전송)
  let revealedAnswer = '';    // 라운드 종료 시 전체 공개용
  let category = '자유';
  let selectedSetupCategory = '자유';
  let setupDraftAnswer = '';
  let isAnswerMasked = false;
  let isGuessInputMode = false;

  let askerCursor = 0;
  let currentAskerId = '';
  let currentAskerName = '';
  let questionCount = 0;
  let pendingQuestion = null; // { num, askerId, askerName, text, mode }
  let qaLog = [];             // [{ num, askerId, askerName, text, verdict }]
  let timeLeft = SET_ANSWER_TIME;
  let maxTimeForPhase = SET_ANSWER_TIME;
  let roundEndSummary = null; // { reason, answer, winnerId, winnerName, scoreGain, setterBonus }

  let isGameOver = false;
  let isTransitioning = false;
  let _lastActionModeKey = '';

  let hostTimerInterval = null;
  const _pendingTimers = new Set();

  function _setGameTimeout(fn, ms) {
    const id = setTimeout(() => {
      _pendingTimers.delete(id);
      if (!isGameOver) fn();
    }, ms);
    _pendingTimers.add(id);
    return id;
  }

  function _clearAllTimers() {
    if (hostTimerInterval) {
      clearInterval(hostTimerInterval);
      hostTimerInterval = null;
    }
    _pendingTimers.forEach((id) => clearTimeout(id));
    _pendingTimers.clear();
  }

  function _escapeHtml(str) {
    if (window.GachiStage && typeof window.GachiStage.escapeHtml === 'function') {
      return window.GachiStage.escapeHtml(str);
    }
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function _normalizeAnswer(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/[\s?!.,~"'`·\-_()[\]{}]+/g, '');
  }

  function _pickRandomFallback() {
    return FALLBACK_ANSWERS[Math.floor(Math.random() * FALLBACK_ANSWERS.length)];
  }

  function _isDevMode() {
    return Boolean(_context && _context.isDevMode);
  }

  function _isSpectator() {
    return Boolean(_context && _context.isSpectator && !_isDevMode());
  }

  function _getSafeSetterIdx() {
    if (!players || players.length === 0) return 0;
    return ((setterIdx % players.length) + players.length) % players.length;
  }

  function _getCurrentSetter() {
    if (!players || players.length === 0) return null;
    return players[_getSafeSetterIdx()] || players[0];
  }

  function _isActualSetter() {
    if (_isSpectator()) return false;
    const setter = _getCurrentSetter();
    return Boolean(setter && String(setter.id) === String(myId));
  }

  function _canActAsSetter() {
    return _isDevMode() || _isActualSetter();
  }

  function _getAskOrder() {
    const setter = _getCurrentSetter();
    const setterId = setter ? String(setter.id) : '';
    const nonSetters = players.filter((p) => String(p.id) !== setterId);
    return nonSetters.length > 0 ? nonSetters : [...players];
  }

  function _isActualAsker() {
    if (_isSpectator()) return false;
    return Boolean(currentAskerId && String(currentAskerId) === String(myId) && !_isActualSetter());
  }

  function _canActAsAsker() {
    return _isDevMode() || _isActualAsker();
  }

  function _calcCorrectScore(qNum) {
    const safeQ = Math.max(1, Math.min(MAX_QUESTIONS, Number(qNum) || 1));
    return Math.max(100, 300 - (safeQ - 1) * 10);
  }

  function _playSfx(methodName) {
    try {
      if (typeof Sound !== 'undefined' && typeof Sound[methodName] === 'function') {
        Sound[methodName]();
      }
    } catch (err) {
      console.warn('[TwentyQ] sfx error:', err);
    }
  }

  function _korCountLabel(n) {
    const map = [
      '', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열',
      '열한', '열두', '열세', '열네', '열다섯', '열여섯', '열일곱', '열여덟', '열아홉', '스무'
    ];
    return map[n] || `${n}`;
  }

  function _categoryHeadline() {
    if (!category || category === '자유') return '이것은 무엇일까요?';
    return `이것은 ${category}입니다`;
  }

  /* ═══════════════════════════════════════════════════════════════
     초기화 & 종료
     ═══════════════════════════════════════════════════════════════ */
  function init(container, onResult, context) {
    _clearAllTimers();
    _container = container;
    _onResult = onResult;
    _context = context || {};

    const isDev = Boolean(_context && _context.isDevMode);
    isHost = Boolean((_context && (_context.isHost || _context.isDevMode)) || (typeof P2P !== 'undefined' && P2P.isHost()));
    myId = String((_context && _context.myId) || (typeof P2P !== 'undefined' && P2P.getMyId()) || (isDev ? 'dev-player' : ''));
    players = (Array.isArray(_context.players) && _context.players.length > 0)
      ? [..._context.players]
      : [{ id: myId, name: _context.myNickname || '호스트', isHost: true }];

    round = 1;
    totalRounds = (typeof _context.targetRounds === 'number')
      ? Math.max(1, Math.min(20, _context.targetRounds))
      : 3;
    setterIdx = 0;
    scores = {};
    players.forEach((p) => { scores[p.id] = 0; });

    phase = 'setting';
    secretAnswer = '';
    revealedAnswer = '';
    category = '자유';
    selectedSetupCategory = '자유';
    setupDraftAnswer = '';
    isAnswerMasked = false;
    isGuessInputMode = false;

    askerCursor = 0;
    currentAskerId = '';
    currentAskerName = '';
    questionCount = 0;
    pendingQuestion = null;
    qaLog = [];
    timeLeft = SET_ANSWER_TIME;
    maxTimeForPhase = SET_ANSWER_TIME;
    roundEndSummary = null;
    isGameOver = false;
    isTransitioning = false;
    _lastActionModeKey = '';

    _buildLayout();
    if (typeof P2P !== 'undefined' && typeof P2P.onMessage === 'function') {
      P2P.onMessage(_onMessage);
    }
    window.addEventListener('keydown', _handleGlobalKeyDown);

    _updateAllUI();

    if (isHost) {
      _setGameTimeout(() => { _hostStartSettingPhase(); }, 250);
    }
  }

  function destroy() {
    isGameOver = true;
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onMessage);
    }
    window.removeEventListener('keydown', _handleGlobalKeyDown);
    _clearAllTimers();
    _stageEl = null;
  }

  function _handleGlobalKeyDown(e) {
    if (isGameOver || phase !== 'answering' || !_canActAsSetter()) return;
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || (e.target && e.target.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const key = String(e.key || '').toLowerCase();
    if (key === 'o') {
      e.preventDefault();
      _submitVerdict('O');
    } else if (key === 'x') {
      e.preventDefault();
      _submitVerdict('X');
    } else if (key === '?' || key === '/') {
      e.preventDefault();
      _submitVerdict('Q');
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     GachiStage (.g.W.twentyq) 레이아웃
     ═══════════════════════════════════════════════════════════════ */
  function _buildLayout() {
    if (!_container) return;
    _container.innerHTML = `
      <div class="g W twentyq" id="twentyq-stage">
        <div class="in">
          <header class="hd">
            <h1>스무고개<span id="tq-round-sub">${round}라운드 / ${totalRounds}</span></h1>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>

          <div class="op" id="tq-op-rail"></div>

          <main class="md" id="tq-md">
            <div class="qq" id="tq-qq"></div>
          </main>

          <footer class="ac" id="tq-ac">
            <div class="tm"><i id="tq-timer-fill" style="width:100%"></i></div>
            <div class="tt">
              <h2 id="tq-ac-title">출제 준비 중</h2>
              <p id="tq-ac-sub">잠시만 기다려 주세요.</p>
            </div>
            <div class="bt" id="tq-ac-bt"></div>
          </footer>
        </div>
      </div>
    `;

    _stageEl = _container.querySelector('#twentyq-stage');
    if (window.GachiStage && _stageEl) {
      window.GachiStage.bindHeaderActions(_stageEl, {
        onRules: _openRules
      });
    }
  }

  function _openRules() {
    if (!window.GachiStage || !_stageEl) return;
    window.GachiStage.openRulesModal(_stageEl, {
      id: 'tq-rules-modal',
      title: '스무고개 규칙',
      sections: [
        {
          heading: '진행 방식',
          lines: [
            '출제자가 주제와 비밀 정답을 정하면, 나머지 참가자가 돌아가며 질문해요.',
            '출제자는 질문에 O, X, ?(애매), 정답! 중 하나로 답해요.'
          ]
        },
        {
          heading: '점수와 승패',
          lines: [
            '20번 안에 정답을 맞히면 적게 묻고 맞힐수록 높은 점수(최대 300점)를 얻어요.',
            '20번 안에 아무도 못 맞히면 출제자가 방어 보너스 150점을 얻어요.'
          ]
        }
      ]
    });
  }

  /* ═══════════════════════════════════════════════════════════════
     호스트 라운드 흐름
     ═══════════════════════════════════════════════════════════════ */
  function _hostStartSettingPhase() {
    if (!isHost || isGameOver) return;
    _clearAllTimers();
    isTransitioning = false;
    phase = 'setting';
    secretAnswer = '';
    revealedAnswer = '';
    category = '자유';
    selectedSetupCategory = '자유';
    setupDraftAnswer = '';
    isAnswerMasked = false;
    isGuessInputMode = false;
    questionCount = 0;
    pendingQuestion = null;
    qaLog = [];
    roundEndSummary = null;
    askerCursor = 0;
    currentAskerId = '';
    currentAskerName = '';

    const setter = _getCurrentSetter();
    const pkt = {
      type: 'TQ_PHASE_SETTING',
      round,
      totalRounds,
      setterIdx: _getSafeSetterIdx(),
      setterId: setter ? setter.id : '',
      setterName: setter ? setter.name : '출제자',
      scores,
      timeLeft: SET_ANSWER_TIME
    };
    if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send(pkt);
    _applyPhaseSetting(pkt);

    _startHostTimer(SET_ANSWER_TIME, () => {
      if (phase !== 'setting' || isGameOver) return;
      const fb = _pickRandomFallback();
      _hostCommitSecretAnswer(fb.word, fb.category, true);
    });
  }

  function _hostCommitSecretAnswer(rawWord, rawCategory, isAuto) {
    if (!isHost || isGameOver || phase !== 'setting') return;
    const cleaned = String(rawWord || '').trim().slice(0, 20);
    if (!cleaned) return;
    const validCat = CATEGORIES.includes(rawCategory) ? rawCategory : '자유';

    _clearAllTimers();
    secretAnswer = cleaned;
    revealedAnswer = '';
    category = validCat;
    questionCount = 0;
    pendingQuestion = null;
    qaLog = [];
    askerCursor = 0;

    const order = _getAskOrder();
    const firstAsker = order[0] || players[0];
    currentAskerId = firstAsker ? String(firstAsker.id) : '';
    currentAskerName = firstAsker ? firstAsker.name : '참가자';

    const setter = _getCurrentSetter();
    const pkt = {
      type: 'TQ_ROUND_START',
      round,
      totalRounds,
      setterIdx: _getSafeSetterIdx(),
      setterId: setter ? setter.id : '',
      setterName: setter ? setter.name : '출제자',
      category: validCat,
      currentAskerId,
      currentAskerName,
      timeLeft: ASK_TIME,
      isAuto: Boolean(isAuto)
    };
    if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send(pkt);
    _applyRoundStart(pkt);

    _startHostTimer(ASK_TIME, () => {
      if (phase !== 'asking' || isGameOver) return;
      _hostHandleAskTimeout();
    });
  }

  function _hostHandleAsk(askerId, askerName, rawText, rawMode) {
    if (!isHost || isGameOver || phase !== 'asking') return;
    const text = String(rawText || '').trim().slice(0, 60);
    if (!text) return;

    const mode = rawMode === 'guess' ? 'guess' : 'question';
    if (!_isDevMode() && String(askerId) !== String(currentAskerId)) return;

    _clearAllTimers();
    const qNum = questionCount + 1;

    if (mode === 'guess' && secretAnswer) {
      const normGuess = _normalizeAnswer(text);
      const normAns = _normalizeAnswer(secretAnswer);
      if (normGuess && normAns && normGuess === normAns) {
        questionCount = qNum;
        const entry = { num: qNum, askerId, askerName, text, mode, verdict: 'CORRECT' };
        qaLog.push(entry);
        _hostFinishRound('correct', askerId, askerName, entry);
        return;
      }
    }

    pendingQuestion = { num: qNum, askerId, askerName, text, mode };
    const pkt = {
      type: 'TQ_QUESTION_PENDING',
      pendingQuestion,
      timeLeft: ANSWER_TIME
    };
    if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send(pkt);
    _applyQuestionPending(pkt);

    _startHostTimer(ANSWER_TIME, () => {
      if (phase !== 'answering' || isGameOver || !pendingQuestion) return;
      _hostHandleVerdict('Q', true);
    });
  }

  function _hostHandleVerdict(rawVerdict, isAuto) {
    if (!isHost || isGameOver || phase !== 'answering' || !pendingQuestion) return;
    const verdict = ['O', 'X', 'Q', 'CORRECT'].includes(rawVerdict) ? rawVerdict : 'Q';

    _clearAllTimers();
    const q = pendingQuestion;
    pendingQuestion = null;
    questionCount = q.num;

    const finalVerdict = (verdict === 'X' && q.mode === 'guess') ? 'WRONG' : verdict;
    const entry = {
      num: q.num,
      askerId: q.askerId,
      askerName: q.askerName,
      text: q.text,
      mode: q.mode,
      verdict: finalVerdict,
      isAuto: Boolean(isAuto)
    };
    qaLog.push(entry);

    if (finalVerdict === 'CORRECT') {
      _hostFinishRound('correct', q.askerId, q.askerName, entry);
      return;
    }

    if (questionCount >= MAX_QUESTIONS) {
      _hostFinishRound('exhausted', '', '', entry);
      return;
    }

    const next = _advanceAsker();
    const pkt = {
      type: 'TQ_QUESTION_ANSWERED',
      entry,
      questionCount,
      nextAskerId: next ? String(next.id) : '',
      nextAskerName: next ? next.name : '',
      timeLeft: ASK_TIME
    };
    if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send(pkt);
    _applyQuestionAnswered(pkt);

    _startHostTimer(ASK_TIME, () => {
      if (phase !== 'asking' || isGameOver) return;
      _hostHandleAskTimeout();
    });
  }

  function _hostHandleAskTimeout() {
    if (!isHost || isGameOver || phase !== 'asking') return;
    _clearAllTimers();
    const timedOutId = currentAskerId;
    const timedOutName = currentAskerName;
    const next = _advanceAsker();

    const pkt = {
      type: 'TQ_ASK_TIMEOUT',
      askerId: timedOutId,
      askerName: timedOutName,
      nextAskerId: next ? String(next.id) : '',
      nextAskerName: next ? next.name : '',
      timeLeft: ASK_TIME
    };
    if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send(pkt);
    _applyAskTimeout(pkt);

    _startHostTimer(ASK_TIME, () => {
      if (phase !== 'asking' || isGameOver) return;
      _hostHandleAskTimeout();
    });
  }

  function _advanceAsker() {
    const order = _getAskOrder();
    if (order.length === 0) return null;
    askerCursor = (askerCursor + 1) % order.length;
    const next = order[askerCursor];
    currentAskerId = next ? String(next.id) : '';
    currentAskerName = next ? next.name : '';
    return next;
  }

  function _hostFinishRound(reason, winnerId, winnerName, lastEntry) {
    if (!isHost || isGameOver || isTransitioning) return;
    isTransitioning = true;
    _clearAllTimers();

    let scoreGain = 0;
    let setterBonus = 0;
    const setter = _getCurrentSetter();

    if (reason === 'correct' && winnerId) {
      scoreGain = _calcCorrectScore(questionCount);
      scores[winnerId] = (scores[winnerId] || 0) + scoreGain;
      if (setter && String(setter.id) !== String(winnerId)) {
        setterBonus = 50;
        scores[setter.id] = (scores[setter.id] || 0) + setterBonus;
      }
    } else if (reason === 'exhausted' && setter) {
      setterBonus = 150;
      scores[setter.id] = (scores[setter.id] || 0) + setterBonus;
    }

    const isFinalRound = round >= totalRounds;
    const pkt = {
      type: 'TQ_ROUND_END',
      reason,
      answer: secretAnswer,
      winnerId: winnerId || '',
      winnerName: winnerName || '',
      scoreGain,
      setterBonus,
      scores,
      questionCount,
      isFinalRound,
      entry: lastEntry || null
    };
    if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send(pkt);
    _applyRoundEnd(pkt);
  }

  function _startHostTimer(seconds, onExpire) {
    if (hostTimerInterval) clearInterval(hostTimerInterval);
    timeLeft = seconds;
    maxTimeForPhase = seconds;
    _updateTimerBar();

    hostTimerInterval = setInterval(() => {
      if (isGameOver) {
        clearInterval(hostTimerInterval);
        hostTimerInterval = null;
        return;
      }
      timeLeft = Math.max(0, timeLeft - 1);
      if (!_isDevMode() && typeof P2P !== 'undefined') {
        P2P.send({ type: 'TQ_TIMER_TICK', timeLeft, maxTime: maxTimeForPhase });
      }
      _updateTimerBar();
      if (timeLeft <= 0) {
        clearInterval(hostTimerInterval);
        hostTimerInterval = null;
        if (typeof onExpire === 'function') onExpire();
      }
    }, 1000);
  }

  /* ═══════════════════════════════════════════════════════════════
     상태 적용 (호스트/게스트 공통)
     ═══════════════════════════════════════════════════════════════ */
  function _applyPhaseSetting(data) {
    round = data.round || round;
    totalRounds = data.totalRounds || totalRounds;
    if (typeof data.setterIdx === 'number') setterIdx = data.setterIdx;
    if (data.scores) scores = { ...data.scores };

    phase = 'setting';
    revealedAnswer = '';
    if (!isHost) secretAnswer = '';
    category = '자유';
    selectedSetupCategory = '자유';
    setupDraftAnswer = '';
    isAnswerMasked = false;
    isGuessInputMode = false;
    questionCount = 0;
    pendingQuestion = null;
    qaLog = [];
    roundEndSummary = null;
    currentAskerId = '';
    currentAskerName = '';
    timeLeft = data.timeLeft || SET_ANSWER_TIME;
    maxTimeForPhase = SET_ANSWER_TIME;
    _lastActionModeKey = '';

    _updateAllUI();
    _playSfx('playTurnChange');
  }

  function _applyRoundStart(data) {
    round = data.round || round;
    totalRounds = data.totalRounds || totalRounds;
    if (typeof data.setterIdx === 'number') setterIdx = data.setterIdx;
    category = data.category || '자유';
    currentAskerId = String(data.currentAskerId || '');
    currentAskerName = data.currentAskerName || '';
    questionCount = 0;
    pendingQuestion = null;
    qaLog = [];
    roundEndSummary = null;
    phase = 'asking';
    isGuessInputMode = false;
    timeLeft = data.timeLeft || ASK_TIME;
    maxTimeForPhase = ASK_TIME;
    _lastActionModeKey = '';

    _updateAllUI();
    _playSfx('playStart');
  }

  function _applyQuestionPending(data) {
    pendingQuestion = data.pendingQuestion || null;
    phase = 'answering';
    isGuessInputMode = false;
    timeLeft = data.timeLeft || ANSWER_TIME;
    maxTimeForPhase = ANSWER_TIME;
    _lastActionModeKey = '';

    _updateAllUI();
    _playSfx('playClick');
  }

  function _applyQuestionAnswered(data) {
    if (data.entry && !qaLog.some((e) => e.num === data.entry.num)) {
      qaLog.push(data.entry);
    }
    pendingQuestion = null;
    questionCount = typeof data.questionCount === 'number' ? data.questionCount : qaLog.length;
    currentAskerId = String(data.nextAskerId || '');
    currentAskerName = data.nextAskerName || '';
    phase = 'asking';
    isGuessInputMode = false;
    timeLeft = data.timeLeft || ASK_TIME;
    maxTimeForPhase = ASK_TIME;
    _lastActionModeKey = '';

    _updateAllUI();
    if (data.entry && data.entry.verdict === 'O') _playSfx('playCorrect');
    else if (data.entry && (data.entry.verdict === 'X' || data.entry.verdict === 'WRONG')) _playSfx('playWrong');
    else _playSfx('playClick');
  }

  function _applyAskTimeout(data) {
    currentAskerId = String(data.nextAskerId || '');
    currentAskerName = data.nextAskerName || '';
    phase = 'asking';
    isGuessInputMode = false;
    timeLeft = data.timeLeft || ASK_TIME;
    maxTimeForPhase = ASK_TIME;
    _lastActionModeKey = '';

    _updateAllUI();
    _playSfx('playTurnChange');
  }

  function _applyRoundEnd(data) {
    if (data.entry && !qaLog.some((e) => e.num === data.entry.num)) {
      qaLog.push(data.entry);
    }
    pendingQuestion = null;
    if (data.scores) scores = { ...data.scores };
    if (typeof data.questionCount === 'number') questionCount = data.questionCount;
    revealedAnswer = data.answer || revealedAnswer || secretAnswer;
    roundEndSummary = {
      reason: data.reason,
      answer: revealedAnswer,
      winnerId: data.winnerId || '',
      winnerName: data.winnerName || '',
      scoreGain: data.scoreGain || 0,
      setterBonus: data.setterBonus || 0
    };
    phase = 'round_end';
    timeLeft = 0;
    _lastActionModeKey = '';

    _updateAllUI();

    if (data.reason === 'correct') _playSfx('playCorrect');
    else _playSfx('playWrong');

    if (data.isFinalRound || round >= totalRounds) {
      if (isHost) {
        _setGameTimeout(() => {
          const pkt = { type: 'TQ_GAME_OVER', scores };
          if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send(pkt);
          _applyGameOver(pkt);
        }, 2600);
      }
      return;
    }

    if (isHost) {
      _setGameTimeout(() => {
        round += 1;
        setterIdx = (setterIdx + 1) % Math.max(1, players.length);
        _hostStartSettingPhase();
      }, 3200);
    }
  }

  function _applyGameOver(data) {
    if (isGameOver) return;
    isGameOver = true;
    phase = 'game_over';
    _clearAllTimers();
    if (data && data.scores) scores = { ...data.scores };

    _updateAllUI();

    const sorted = [...players].sort((a, b) => (scores[b.id] || 0) - (scores[a.id] || 0));
    const topScore = sorted[0] ? (scores[sorted[0].id] || 0) : 0;
    const winners = sorted.filter((p) => (scores[p.id] || 0) === topScore);
    const isDraw = winners.length > 1 && topScore > 0;
    const iWon = !_isSpectator() && winners.some((w) => String(w.id) === String(myId));

    const winnerNames = winners.map((w) => w.name).join(', ');
    const reason = isDraw
      ? `공동 우승: ${winnerNames} (${topScore}점)`
      : (iWon
        ? `최종 우승! (${topScore}점)`
        : `${winnerNames || '상대방'}님 우승 (${topScore}점)`);

    _setGameTimeout(() => {
      if (_onResult) _onResult(isDraw ? 'draw' : iWon, reason);
    }, 800);
  }

  /* ═══════════════════════════════════════════════════════════════
     사용자 입력 액션
     ═══════════════════════════════════════════════════════════════ */
  function _submitSecretAnswer() {
    if (phase !== 'setting' || !_canActAsSetter()) return;
    const input = _stageEl && _stageEl.querySelector('#tq-secret-input');
    const raw = (input ? input.value : setupDraftAnswer).trim().slice(0, 20);
    if (!raw) {
      if (input) input.focus();
      return;
    }

    secretAnswer = raw;
    setupDraftAnswer = raw;
    _playSfx('playClick');

    if (isHost) {
      _hostCommitSecretAnswer(raw, selectedSetupCategory, false);
    } else if (typeof P2P !== 'undefined') {
      P2P.send({
        type: 'TQ_SET_ANSWER',
        setterId: myId,
        answer: raw,
        category: selectedSetupCategory
      });
    }
  }

  function _pickRandomAnswerIntoSetup() {
    if (phase !== 'setting' || !_canActAsSetter()) return;
    const fb = _pickRandomFallback();
    selectedSetupCategory = fb.category;
    setupDraftAnswer = fb.word;
    _playSfx('playClick');
    _renderMain();
    const input = _stageEl && _stageEl.querySelector('#tq-secret-input');
    if (input) {
      input.value = fb.word;
      input.focus();
    }
  }

  function _submitQuestion(forceMode) {
    if (phase !== 'asking' || !_canActAsAsker()) return;
    const input = _stageEl && _stageEl.querySelector('#tq-ask-input');
    const text = (input ? input.value : '').trim().slice(0, 60);
    if (!text) {
      if (input) input.focus();
      return;
    }

    const mode = forceMode || (isGuessInputMode ? 'guess' : 'question');
    if (input) input.value = '';
    isGuessInputMode = false;
    _playSfx('playClick');

    const askerId = _isDevMode() ? (currentAskerId || myId) : myId;
    const askerObj = players.find((p) => String(p.id) === String(askerId));
    const askerName = askerObj ? askerObj.name : (_context.myNickname || '나');

    if (isHost) {
      _hostHandleAsk(askerId, askerName, text, mode);
    } else if (typeof P2P !== 'undefined') {
      P2P.send({
        type: 'TQ_SUBMIT_ASK',
        askerId,
        askerName,
        text,
        mode
      });
    }
  }

  function _submitVerdict(verdict) {
    if (phase !== 'answering' || !_canActAsSetter() || !pendingQuestion) return;
    _playSfx('playClick');
    if (isHost) {
      _hostHandleVerdict(verdict, false);
    } else if (typeof P2P !== 'undefined') {
      P2P.send({
        type: 'TQ_SUBMIT_VERDICT',
        setterId: myId,
        verdict
      });
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     UI 렌더링
     ═══════════════════════════════════════════════════════════════ */
  function _updateAllUI() {
    if (!_stageEl) return;
    _renderHeader();
    _renderPlayersRail();
    _renderMain();
    _renderActionBar();
    _updateTimerBar();
  }

  function _renderHeader() {
    const sub = _stageEl && _stageEl.querySelector('#tq-round-sub');
    if (sub) sub.textContent = `${round}라운드 / ${totalRounds}`;
  }

  function _renderPlayersRail() {
    const rail = _stageEl && _stageEl.querySelector('#tq-op-rail');
    if (!rail || !window.GachiStage) return;

    const setter = _getCurrentSetter();
    const setterId = setter ? String(setter.id) : '';
    const askOrder = _getAskOrder();
    const activeAskerIdx = askOrder.findIndex((p) => String(p.id) === String(currentAskerId));

    rail.innerHTML = players.map((p) => {
      const pid = String(p.id);
      const isMe = pid === String(myId);
      const isSetter = pid === setterId;
      const isAsker = pid === String(currentAskerId);

      let subText = '대기';
      let isTurn = false;

      if (phase === 'setting') {
        if (isSetter) {
          subText = '정답 정하는 중';
          isTurn = true;
        } else {
          subText = '기다리는 중';
        }
      } else if (phase === 'asking') {
        if (isSetter) {
          subText = '문제 낸 사람';
        } else if (isAsker) {
          subText = '질문할 차례';
          isTurn = true;
        } else if (activeAskerIdx >= 0 && askOrder.length > 1) {
          const myOrderIdx = askOrder.findIndex((q) => String(q.id) === pid);
          const dist = (myOrderIdx - activeAskerIdx + askOrder.length) % askOrder.length;
          if (dist === 1) subText = '다음';
          else if (dist === 2) subText = '그다음';
          else subText = '대기';
        }
      } else if (phase === 'answering') {
        if (isSetter) {
          subText = '답변할 차례';
          isTurn = true;
        } else if (isAsker) {
          subText = '질문함';
        } else {
          subText = '지켜보는 중';
        }
      } else if (phase === 'round_end' || phase === 'game_over') {
        if (roundEndSummary && String(roundEndSummary.winnerId) === pid) {
          subText = '정답!';
          isTurn = true;
        } else if (isSetter) {
          subText = '문제 낸 사람';
        } else {
          subText = '라운드 종료';
        }
      }

      return window.GachiStage.renderPlayerStrip({
        player: p,
        nameOverride: isMe ? '나' : p.name,
        subText,
        bigHtml: String(scores[p.id] || 0),
        isTurn,
        isOut: false
      });
    }).join('');
  }

  function _renderMain() {
    const qq = _stageEl && _stageEl.querySelector('#tq-qq');
    if (!qq) return;

    const setter = _getCurrentSetter();
    const setterName = setter ? setter.name : '출제자';

    if (phase === 'setting') {
      if (_canActAsSetter()) {
        const catsHtml = CATEGORIES.map((cat) => `
          <button type="button" class="tq-cat-btn" data-tq-cat="${_escapeHtml(cat)}" aria-pressed="${selectedSetupCategory === cat ? 'true' : 'false'}">${_escapeHtml(cat)}</button>
        `).join('');

        qq.innerHTML = `
          <div class="tq-setup">
            <h2>출제할 정답을 정하세요</h2>
            <div>
              <p class="tq-setup-cap">주제 선택</p>
              <div class="tq-cats" id="tq-cat-group" role="group" aria-label="주제 선택">${catsHtml}</div>
            </div>
            <div class="tq-setup-row">
              <input type="text" class="fi" id="tq-secret-input" maxlength="20" value="${_escapeHtml(setupDraftAnswer)}" placeholder="비밀 정답 입력 (예: 우산, 펭귄)" aria-label="비밀 정답 입력" autocomplete="off" />
            </div>
          </div>
        `;

        const catGroup = qq.querySelector('#tq-cat-group');
        if (catGroup) {
          catGroup.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-tq-cat]');
            if (!btn) return;
            selectedSetupCategory = btn.getAttribute('data-tq-cat') || '자유';
            catGroup.querySelectorAll('[data-tq-cat]').forEach((b) => {
              b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
            });
            _playSfx('playClick');
          });
        }
        const secInput = qq.querySelector('#tq-secret-input');
        if (secInput) {
          secInput.addEventListener('input', () => {
            setupDraftAnswer = secInput.value;
          });
          secInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              _submitSecretAnswer();
            }
          });
        }
      } else {
        qq.innerHTML = `
          <div class="tq-wait">
            <h2>${_escapeHtml(setterName)}님이 문제를 정하는 중</h2>
            <p>잠시 후 스무고개가 시작돼요.</p>
          </div>
        `;
      }
      return;
    }

    const showSecretToggle = (_isActualSetter() || (_isDevMode() && secretAnswer)) && phase !== 'round_end' && phase !== 'game_over';
    const secretBtnHtml = showSecretToggle
      ? `<button type="button" class="tq-secret-btn" id="btn-tq-toggle-secret" aria-label="내 정답 보기 토글">${isAnswerMasked ? '내 정답 보기' : `내 정답: ${_escapeHtml(secretAnswer)}`}</button>`
      : '';

    let revealHtml = '';
    if ((phase === 'round_end' || phase === 'game_over') && roundEndSummary) {
      let summaryText = '';
      if (roundEndSummary.reason === 'correct') {
        summaryText = `${roundEndSummary.winnerName}님이 ${questionCount}번째에 맞혔어요 (+${roundEndSummary.scoreGain}점)`;
      } else if (roundEndSummary.reason === 'exhausted') {
        summaryText = `스무 번 안에 못 맞혀서 출제자 방어 성공 (+${roundEndSummary.setterBonus}점)`;
      } else {
        summaryText = '출제자가 나가서 이번 라운드가 끝났어요.';
      }
      revealHtml = `
        <div class="tq-reveal">
          <strong>정답: ${_escapeHtml(roundEndSummary.answer || revealedAnswer || '비공개')}</strong>
          <span>${_escapeHtml(summaryText)}</span>
        </div>
      `;
    }

    const logByNum = new Map();
    qaLog.forEach((entry) => {
      if (entry && typeof entry.num === 'number') logByNum.set(entry.num, entry);
    });

    const nextActiveNum = pendingQuestion
      ? pendingQuestion.num
      : (phase === 'asking' ? Math.min(MAX_QUESTIONS, qaLog.length + 1) : -1);

    const rows = [];
    for (let n = 1; n <= MAX_QUESTIONS; n += 1) {
      const done = logByNum.get(n);
      if (done) {
        const meta = VERDICT_DISPLAY[done.verdict] || { mark: '?', cls: 'q' };
        rows.push(`<li><i>${n}</i><span>${_escapeHtml(done.text)}</span><em class="${meta.cls}">${meta.mark}</em></li>`);
      } else if (pendingQuestion && pendingQuestion.num === n) {
        rows.push(`<li class="nw"><i>${n}</i><span>${_escapeHtml(pendingQuestion.text)}</span><em class="pend">대기</em></li>`);
      } else if (n === nextActiveNum) {
        const turnPrompt = _canActAsAsker() ? '물어볼 차례' : `${_escapeHtml(currentAskerName || '참가자')} 차례`;
        rows.push(`<li class="nw"><i>${n}</i><span>${turnPrompt}</span><em></em></li>`);
      } else {
        rows.push(`<li><i>${n}</i><span></span><em></em></li>`);
      }
    }

    qq.innerHTML = `
      <div class="qq-head">
        <h2>${_escapeHtml(_categoryHeadline())}</h2>
        ${secretBtnHtml}
      </div>
      ${revealHtml}
      <ol id="tq-qa-list">${rows.join('')}</ol>
    `;

    const toggleBtn = qq.querySelector('#btn-tq-toggle-secret');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        isAnswerMasked = !isAnswerMasked;
        toggleBtn.textContent = isAnswerMasked ? '내 정답 보기' : `내 정답: ${secretAnswer}`;
      });
    }

    const listEl = qq.querySelector('#tq-qa-list');
    const activeRow = listEl && listEl.querySelector('li.nw');
    if (listEl && activeRow && listEl.scrollHeight > listEl.clientHeight + 2) {
      const rowH = activeRow.offsetHeight || 33;
      const activeBottom = activeRow.offsetTop + rowH;
      if (activeBottom <= listEl.clientHeight) {
        listEl.scrollTop = 0;
      } else {
        const overflow = activeBottom - listEl.clientHeight;
        listEl.scrollTop = Math.ceil(overflow / rowH) * rowH;
      }
    }
  }

  function _renderActionBar() {
    if (!_stageEl) return;
    const titleEl = _stageEl.querySelector('#tq-ac-title');
    const subEl = _stageEl.querySelector('#tq-ac-sub');
    const btEl = _stageEl.querySelector('#tq-ac-bt');
    if (!titleEl || !subEl || !btEl) return;

    const setter = _getCurrentSetter();
    const setterName = setter ? setter.name : '출제자';
    const remain = Math.max(0, MAX_QUESTIONS - qaLog.length);

    let modeKey = `${phase}`;

    if (phase === 'setting') {
      if (_canActAsSetter()) {
        titleEl.textContent = '정답을 정하고 시작해 주세요';
        subEl.textContent = '시간이 지나면 추천 정답으로 자동 시작돼요.';
        modeKey = 'setting:setter';
        btEl.dataset.mode = 'setting';
        if (_lastActionModeKey !== modeKey) {
          btEl.innerHTML = `
            <button type="button" class="al" id="btn-tq-random">추천</button>
            <button type="button" class="go" id="btn-tq-confirm-secret">정답 확정하고 시작</button>
          `;
          btEl.querySelector('#btn-tq-random')?.addEventListener('click', _pickRandomAnswerIntoSetup);
          btEl.querySelector('#btn-tq-confirm-secret')?.addEventListener('click', _submitSecretAnswer);
        }
      } else {
        titleEl.textContent = `${setterName}님이 문제를 정하고 있어요`;
        subEl.textContent = '출제가 끝나면 바로 질문을 시작해요.';
        modeKey = 'setting:wait';
        if (_lastActionModeKey !== modeKey) btEl.innerHTML = '';
      }
    } else if (phase === 'asking') {
      if (_canActAsAsker()) {
        titleEl.textContent = `${_korCountLabel(remain)} 번 더 물어볼 수 있어요`;
        subEl.textContent = isGuessInputMode
          ? '정답을 바로 입력해 보세요.'
          : '적게 묻고 맞힐수록 점수가 커요.';
        modeKey = `asking:asker:${isGuessInputMode ? 'guess' : 'ask'}`;
        btEl.dataset.mode = 'ask';
        if (_lastActionModeKey !== modeKey) {
          const prevVal = btEl.querySelector('#tq-ask-input') ? btEl.querySelector('#tq-ask-input').value : '';
          btEl.innerHTML = `
            <input type="text" class="fi" id="tq-ask-input" maxlength="60" aria-label="${isGuessInputMode ? '정답 입력' : '질문'}" placeholder="${isGuessInputMode ? '정답을 바로 입력하세요' : '예, 아니오로 답할 질문'}" autocomplete="off" />
            <button type="button" class="go" id="btn-tq-ask">${isGuessInputMode ? '정답 제출' : '묻기'}</button>
            <button type="button" class="al" id="btn-tq-guess" aria-pressed="${isGuessInputMode ? 'true' : 'false'}">정답 말하기</button>
          `;
          const inp = btEl.querySelector('#tq-ask-input');
          if (inp) {
            inp.value = prevVal;
            inp.addEventListener('keydown', (e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                _submitQuestion();
              }
            });
          }
          btEl.querySelector('#btn-tq-ask')?.addEventListener('click', () => _submitQuestion());
          btEl.querySelector('#btn-tq-guess')?.addEventListener('click', () => {
            const curInput = btEl.querySelector('#tq-ask-input');
            const txt = curInput ? curInput.value.trim() : '';
            if (txt && !isGuessInputMode) {
              _submitQuestion('guess');
              return;
            }
            isGuessInputMode = !isGuessInputMode;
            _renderActionBar();
            btEl.querySelector('#tq-ask-input')?.focus();
          });
        }
      } else if (_isActualSetter()) {
        titleEl.textContent = `${currentAskerName || '참가자'}님이 질문을 고민하고 있어요`;
        subEl.textContent = `남은 기회 ${remain}번 · 질문이 오면 O, X로 답해 주세요.`;
        modeKey = 'asking:setter';
        if (_lastActionModeKey !== modeKey) btEl.innerHTML = '';
      } else {
        titleEl.textContent = `${currentAskerName || '참가자'}님이 질문할 차례예요`;
        subEl.textContent = `남은 기회 ${remain}번 · 다음 차례를 준비해 보세요.`;
        modeKey = 'asking:wait';
        if (_lastActionModeKey !== modeKey) btEl.innerHTML = '';
      }
    } else if (phase === 'answering' && pendingQuestion) {
      if (_canActAsSetter()) {
        titleEl.textContent = `"${pendingQuestion.text}"`;
        subEl.textContent = `${pendingQuestion.askerName}님의 ${pendingQuestion.mode === 'guess' ? '정답 도전' : '질문'} · 단축키 O / X / ?`;
        modeKey = 'answering:setter';
        btEl.dataset.mode = 'verdict';
        if (_lastActionModeKey !== modeKey) {
          btEl.innerHTML = `
            <button type="button" class="go" data-verdict="O">O 맞음</button>
            <button type="button" class="al" data-verdict="X">X 아님</button>
            <button type="button" class="al" data-verdict="Q">? 애매</button>
            <button type="button" class="al" data-verdict="CORRECT">정답!</button>
          `;
          btEl.querySelectorAll('[data-verdict]').forEach((btn) => {
            btn.addEventListener('click', () => _submitVerdict(btn.getAttribute('data-verdict')));
          });
        }
      } else {
        titleEl.textContent = `${setterName}님이 답하는 중이에요`;
        subEl.textContent = `"${pendingQuestion.text}"`;
        modeKey = 'answering:wait';
        if (_lastActionModeKey !== modeKey) btEl.innerHTML = '';
      }
    } else {
      titleEl.textContent = phase === 'game_over' ? '게임이 끝났어요' : '잠시 후 다음 라운드가 시작돼요';
      subEl.textContent = revealedAnswer ? `이번 라운드 정답은 "${revealedAnswer}"였어요.` : '점수를 정리하고 있어요.';
      modeKey = `end:${phase}`;
      if (_lastActionModeKey !== modeKey) btEl.innerHTML = '';
    }

    _lastActionModeKey = modeKey;
  }

  function _updateTimerBar() {
    const fill = _stageEl && _stageEl.querySelector('#tq-timer-fill');
    if (!fill) return;
    const pct = maxTimeForPhase > 0 ? Math.max(0, Math.min(100, Math.round((timeLeft / maxTimeForPhase) * 100))) : 0;
    fill.style.width = `${pct}%`;
  }

  /* ═══════════════════════════════════════════════════════════════
     P2P 수신 및 스냅샷 / 퇴장 처리
     ═══════════════════════════════════════════════════════════════ */
  function _onMessage(data, senderId) {
    if (!data || !data.type || isGameOver) return;

    switch (data.type) {
      case 'TQ_SET_ANSWER': {
        if (!isHost || phase !== 'setting') break;
        const setter = _getCurrentSetter();
        const effectiveSender = senderId && senderId !== 'host' ? senderId : data.setterId;
        if (setter && String(effectiveSender) !== String(setter.id)) break;
        _hostCommitSecretAnswer(data.answer, data.category, false);
        break;
      }

      case 'TQ_SUBMIT_ASK': {
        if (!isHost || phase !== 'asking') break;
        const effectiveId = senderId && senderId !== 'host' ? senderId : data.askerId;
        const p = players.find((pl) => String(pl.id) === String(effectiveId));
        if (!p) break;
        _hostHandleAsk(p.id, p.name, data.text, data.mode);
        break;
      }

      case 'TQ_SUBMIT_VERDICT': {
        if (!isHost || phase !== 'answering') break;
        const setter = _getCurrentSetter();
        const effectiveSender = senderId && senderId !== 'host' ? senderId : data.setterId;
        if (setter && String(effectiveSender) !== String(setter.id)) break;
        _hostHandleVerdict(data.verdict, false);
        break;
      }

      case 'TQ_PHASE_SETTING':
        if (!isHost) _applyPhaseSetting(data);
        break;

      case 'TQ_ROUND_START':
        if (!isHost) _applyRoundStart(data);
        break;

      case 'TQ_QUESTION_PENDING':
        if (!isHost) _applyQuestionPending(data);
        break;

      case 'TQ_QUESTION_ANSWERED':
        if (!isHost) _applyQuestionAnswered(data);
        break;

      case 'TQ_ASK_TIMEOUT':
        if (!isHost) _applyAskTimeout(data);
        break;

      case 'TQ_TIMER_TICK':
        if (!isHost) {
          timeLeft = Math.max(0, Number(data.timeLeft) || 0);
          if (data.maxTime) maxTimeForPhase = Number(data.maxTime) || maxTimeForPhase;
          _updateTimerBar();
        }
        break;

      case 'TQ_ROUND_END':
        if (!isHost) _applyRoundEnd(data);
        break;

      case 'TQ_GAME_OVER':
        if (!isHost) _applyGameOver(data);
        break;

      case 'TQ_SYNC_STATE':
        if (!isHost) {
          round = data.round || round;
          totalRounds = data.totalRounds || totalRounds;
          if (typeof data.setterIdx === 'number') setterIdx = data.setterIdx;
          phase = data.phase || phase;
          category = data.category || '자유';
          currentAskerId = String(data.currentAskerId || '');
          currentAskerName = data.currentAskerName || '';
          questionCount = data.questionCount || 0;
          pendingQuestion = data.pendingQuestion || null;
          qaLog = Array.isArray(data.qaLog) ? data.qaLog : [];
          if (data.scores) scores = { ...data.scores };
          timeLeft = typeof data.timeLeft === 'number' ? data.timeLeft : timeLeft;
          maxTimeForPhase = phase === 'setting' ? SET_ANSWER_TIME : (phase === 'answering' ? ANSWER_TIME : ASK_TIME);
          if (phase === 'round_end' || phase === 'game_over') {
            revealedAnswer = data.revealedAnswer || '';
            roundEndSummary = data.roundEndSummary || null;
          }
          _lastActionModeKey = '';
          _updateAllUI();
        }
        break;
    }
  }

  function onSidebarRedrawn() {
    _renderPlayersRail();
  }

  function sendSnapshotTo(targetPeerId) {
    if (!isHost || typeof P2P === 'undefined') return;
    const payload = {
      type: 'TQ_SYNC_STATE',
      round,
      totalRounds,
      setterIdx,
      phase,
      category,
      currentAskerId,
      currentAskerName,
      questionCount,
      pendingQuestion,
      qaLog,
      scores,
      timeLeft
    };
    // 보안: 진행 중에는 정답을 절대 전송하지 않음
    if (phase === 'round_end' || phase === 'game_over') {
      payload.revealedAnswer = revealedAnswer || secretAnswer;
      payload.roundEndSummary = roundEndSummary;
    }
    P2P.send(payload, targetPeerId);
  }

  function removePlayer(playerId) {
    if (isGameOver || !players || players.length === 0) return;
    const idx = players.findIndex((p) => String(p.id) === String(playerId));
    if (idx === -1) return;

    const wasSetter = idx === _getSafeSetterIdx();
    const wasAsker = String(playerId) === String(currentAskerId);

    players.splice(idx, 1);
    if (idx < setterIdx) setterIdx = Math.max(0, setterIdx - 1);
    else if (idx === setterIdx) setterIdx = players.length > 0 ? setterIdx % players.length : 0;

    if (players.length <= 1) {
      _clearAllTimers();
      isGameOver = true;
      const winner = players[0];
      const iWon = !_isSpectator() && Boolean(winner && String(winner.id) === String(myId));
      const reason = iWon ? '상대방이 나가서 승리했어요!' : `${winner ? winner.name : '상대방'}님 승리!`;
      setTimeout(() => { if (_onResult) _onResult(iWon, reason); }, 700);
      return;
    }

    _renderPlayersRail();

    if (!isHost) return;

    if (wasSetter && phase !== 'round_end') {
      isTransitioning = true;
      _clearAllTimers();
      const pkt = {
        type: 'TQ_ROUND_END',
        reason: 'setter_left',
        answer: '',
        winnerId: '',
        winnerName: '',
        scoreGain: 0,
        setterBonus: 0,
        scores,
        questionCount,
        isFinalRound: round >= totalRounds,
        entry: null
      };
      if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send(pkt);
      _applyRoundEnd(pkt);
    } else if (wasAsker && (phase === 'asking' || phase === 'answering')) {
      pendingQuestion = null;
      const next = _advanceAsker();
      if (next) {
        phase = 'asking';
        const pkt = {
          type: 'TQ_ASK_TIMEOUT',
          askerId: playerId,
          askerName: '퇴장한 플레이어',
          nextAskerId: String(next.id),
          nextAskerName: next.name,
          timeLeft: ASK_TIME
        };
        if (!_isDevMode() && typeof P2P !== 'undefined') P2P.send(pkt);
        _applyAskTimeout(pkt);
        _startHostTimer(ASK_TIME, () => {
          if (phase !== 'asking' || isGameOver) return;
          _hostHandleAskTimeout();
        });
      }
    }
  }

  /* ── 검증/디버그 훅 ── */
  const _debug = {
    getState: () => ({
      phase,
      round,
      totalRounds,
      setterIdx,
      category,
      currentAskerId,
      questionCount,
      qaLogLength: qaLog.length,
      hasPending: Boolean(pendingQuestion),
      secretExposedToGuesser: Boolean(!_isActualSetter() && !isHost && secretAnswer)
    }),
    setDemoState: (demo) => {
      if (!demo) return;
      _clearAllTimers();
      if (Array.isArray(demo.players)) players = [...demo.players];
      if (demo.myId) myId = String(demo.myId);
      if (typeof demo.isHost === 'boolean') isHost = demo.isHost;
      if (typeof demo.round === 'number') round = demo.round;
      if (typeof demo.totalRounds === 'number') totalRounds = demo.totalRounds;
      if (typeof demo.setterIdx === 'number') setterIdx = demo.setterIdx;
      if (demo.category) category = demo.category;
      if (demo.phase) phase = demo.phase;
      if (demo.scores) scores = { ...demo.scores };
      if (Array.isArray(demo.qaLog)) {
        qaLog = demo.qaLog.map((e) => ({ ...e }));
        questionCount = qaLog.length;
      }
      if ('pendingQuestion' in demo) pendingQuestion = demo.pendingQuestion ? { ...demo.pendingQuestion } : null;
      if ('currentAskerId' in demo) currentAskerId = demo.currentAskerId != null ? String(demo.currentAskerId) : '';
      if ('currentAskerName' in demo) currentAskerName = demo.currentAskerName || '';
      if ('secretAnswer' in demo) secretAnswer = demo.secretAnswer || '';
      if ('revealedAnswer' in demo) revealedAnswer = demo.revealedAnswer || '';
      if ('roundEndSummary' in demo) roundEndSummary = demo.roundEndSummary || null;
      if (typeof demo.timeLeft === 'number') timeLeft = demo.timeLeft;
      if (typeof demo.maxTime === 'number') maxTimeForPhase = demo.maxTime;
      isGuessInputMode = false;
      _lastActionModeKey = '';
      _updateAllUI();
    },
    submitQuestion: (text, mode) => {
      const inp = _stageEl && _stageEl.querySelector('#tq-ask-input');
      if (inp) inp.value = text;
      _submitQuestion(mode);
    },
    submitVerdict: (verdict) => _submitVerdict(verdict)
  };

  return { init, destroy, sendSnapshotTo, onSidebarRedrawn, removePlayer, _debug };
})();

if (typeof window !== 'undefined') window.TwentyQGame = TwentyQGame;
