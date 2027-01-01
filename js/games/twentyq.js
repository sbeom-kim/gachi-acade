/**
 * twentyq.js - 스무고개 (Twenty Questions) 실시간 P2P 멀티플레이 게임
 * - 캐치마인드 방식 출제자 순환 (라운드마다 다음 플레이어가 출제)
 * - 출제자가 비밀 정답(및 선택 주제)을 먼저 입력 (게스트에게 정답 비공개 유지)
 * - 나머지 플레이어가 한 사람씩 돌아가며 질문/정답을 전송
 * - 출제자는 큰 O / X (? 애매함, 정답!) 버튼으로 답변
 * - 최대 20개 질문 안에 맞히면 정답자가 점수 획득 (빠를수록 고득점), 20고개 방어 시 출제자 보너스
 */
const TwentyQGame = (() => {
  'use strict';

  const MAX_QUESTIONS = 20;
  const SET_ANSWER_TIME = 60;
  const ASK_TIME = 45;
  const ANSWER_TIME = 30;

  const CATEGORIES = ['자유', '동물', '음식', '사물', '장소', '직업', '인물', '영화/만화', '스포츠'];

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

  const VERDICT_META = {
    O:       { label: 'O',     sub: '맞아요',   cls: 'is-o',       icon: 'fa-regular fa-circle' },
    X:       { label: 'X',     sub: '아니에요', cls: 'is-x',       icon: 'fa-solid fa-xmark' },
    Q:       { label: '?',     sub: '애매해요', cls: 'is-q',       icon: 'fa-solid fa-question' },
    CORRECT: { label: '정답!', sub: '정답!',    cls: 'is-correct', icon: 'fa-solid fa-crown' },
    WRONG:   { label: '오답',  sub: '오답',     cls: 'is-wrong',   icon: 'fa-solid fa-circle-xmark' },
    TIMEOUT: { label: '패스',  sub: '시간초과', cls: 'is-timeout', icon: 'fa-solid fa-clock' }
  };

  let _container = null;
  let _onResult = null;
  let _context = null;

  let isHost = false;
  let myId = '';
  let players = [];
  let round = 1;
  let totalRounds = 3;
  let setterIdx = 0;
  let scores = {};

  // phase: 'setting' | 'asking' | 'answering' | 'round_end' | 'game_over'
  let phase = 'setting';
  let secretAnswer = '';      // 호스트 권한 메모리 & 출제자 본인 로컬에만 보관 (추측자 미전송)
  let revealedAnswer = '';    // 라운드 종료 시 전체 공개용
  let category = '자유';
  let selectedSetupCategory = '자유';
  let isAnswerMasked = false;
  let setterTimedOut = false;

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

  let hostTimerInterval = null;
  let countdownInterval = null;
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
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
    _pendingTimers.forEach(id => clearTimeout(id));
    _pendingTimers.clear();
  }

  function _escapeHtml(str) {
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
    const nonSetters = players.filter(p => String(p.id) !== setterId);
    return nonSetters.length > 0 ? nonSetters : [...players];
  }

  function _isActualAsker() {
    if (_isSpectator()) return false;
    return Boolean(currentAskerId && String(currentAskerId) === String(myId) && !_isActualSetter());
  }

  function _canActAsAsker() {
    return _isDevMode() || _isActualAsker();
  }

  function _getMyScore() {
    return (scores && typeof scores[myId] === 'number') ? scores[myId] : 0;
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
    } catch (_) {}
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
    isHost = Boolean((_context && (_context.isHost || _context.isDevMode)) || P2P.isHost());
    myId = String((_context && _context.myId) || P2P.getMyId() || (isDev ? 'dev-player' : ''));
    players = (Array.isArray(_context.players) && _context.players.length > 0)
      ? [..._context.players]
      : [{ id: myId, name: _context.myNickname || '호스트', isHost: true }];

    round = 1;
    totalRounds = (typeof _context.targetRounds === 'number')
      ? Math.max(1, Math.min(20, _context.targetRounds))
      : 3;
    setterIdx = 0;
    scores = {};
    players.forEach(p => { scores[p.id] = 0; });

    phase = 'setting';
    secretAnswer = '';
    revealedAnswer = '';
    category = '자유';
    selectedSetupCategory = '자유';
    isAnswerMasked = false;
    setterTimedOut = false;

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

    _buildLayout();
    P2P.onMessage(_onMessage);
    window.addEventListener('keydown', _handleGlobalKeyDown);

    _updateAllUI();

    if (isHost) {
      _setGameTimeout(() => { _hostStartSettingPhase(); }, 250);
    }
  }

  function destroy() {
    isGameOver = true;
    P2P.offMessage(_onMessage);
    window.removeEventListener('keydown', _handleGlobalKeyDown);
    _clearAllTimers();
    _clearAllSpeechBubbles();
    _cleanupSidebarBadges();
  }

  function _handleGlobalKeyDown(e) {
    if (isGameOver || phase !== 'answering' || !_canActAsSetter()) return;
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.code === 'KeyO') {
      e.preventDefault();
      _clientSubmitVerdict('O');
    } else if (e.code === 'KeyX') {
      e.preventDefault();
      _clientSubmitVerdict('X');
    } else if (e.key === '?' || e.code === 'Slash') {
      e.preventDefault();
      _clientSubmitVerdict('Q');
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     기본 DOM 스캐폴드 & 렌더링
     ═══════════════════════════════════════════════════════════════ */
  function _buildLayout() {
    _container.innerHTML = `
      <div class="twentyq-wrap tq-rel">
        <!-- 라운드 전환 카운트다운 오버레이 -->
        <div id="tq-countdown-overlay" class="tq-countdown-overlay hidden">
          <div id="tq-countdown-number" class="tq-countdown-number">3</div>
          <div class="tq-countdown-label">다음 라운드 준비 중...</div>
        </div>

        <!-- 상단 HUD 카드 -->
        <div class="tq-header-card card game-hud-bar is-stacked">
          <div class="game-hud-row tq-hud-row">
            <div class="game-hud-group">
              <span class="game-hud-pill is-purple" id="tq-round-badge">Round 1/${totalRounds}</span>
              <span class="game-hud-pill is-warn" id="tq-my-score">내 점수: 0점</span>
              <span class="game-hud-pill is-info" id="tq-qcount-badge">질문 0/${MAX_QUESTIONS}</span>
            </div>
            <div class="game-hud-group">
              <span class="game-hud-pill tq-setter-pill" id="tq-setter-badge">
                <i class="fa-solid fa-lightbulb"></i>
                <span id="tq-setter-name">출제자 준비 중</span>
              </span>
              <div class="tq-timer-badge" id="tq-timer-badge">
                <i class="fa-solid fa-stopwatch"></i>
                <span id="tq-timer-text">${SET_ANSWER_TIME}</span>초
              </div>
            </div>
          </div>

          <div class="tq-timer-gauge-track">
            <div class="tq-timer-gauge-fill" id="tq-timer-gauge-fill" style="width:100%;"></div>
          </div>

          <div class="tq-status-banner" id="tq-status-banner">
            <div class="tq-status-main" id="tq-status-main">게임 준비 중...</div>
            <div class="tq-status-sub" id="tq-status-sub">잠시만 기다려 주세요.</div>
          </div>
        </div>

        <!-- 중앙 메인 스테이지 (정답 설정 / 20고개 보드 / 대기 질문 & O X 버튼 / 질문 로그) -->
        <div class="tq-stage-card card">
          <!-- 20칸 질문 진행 도트 -->
          <div class="tq-dots-bar" id="tq-dots-bar" aria-label="스무고개 진행 상황"></div>

          <!-- 단계 A: 출제자 정답 입력 패널 -->
          <div id="tq-setup-area" class="tq-setup-area"></div>

          <!-- 단계 B: 대기 중인 질문 & 출제자 O / X 답변 패널 -->
          <div id="tq-pending-area" class="tq-pending-area hidden"></div>

          <!-- 단계 C: Q&A 누적 기록 -->
          <div id="tq-log-section" class="tq-log-section hidden">
            <div class="tq-log-header">
              <span><i class="fa-solid fa-comments"></i> 질문 기록</span>
              <span class="tq-log-remain" id="tq-log-remain">남은 질문 ${MAX_QUESTIONS}회</span>
            </div>
            <div class="tq-log-list custom-scroll" id="tq-log-list"></div>
          </div>
        </div>

        <!-- 하단 질문/정답 입력 바 -->
        <div class="tq-input-card card" id="tq-input-card"></div>
      </div>
    `;
  }

  function _updateAllUI() {
    _updateHeaderUI();
    _updateTimerUI(timeLeft);
    _updateDotsUI();
    _renderSetupArea();
    _renderPendingArea();
    _renderLogArea();
    _renderInputArea();
    _updateSidebarRoles();
  }

  function _updateHeaderUI() {
    const roundBadge = document.getElementById('tq-round-badge');
    const scoreEl = document.getElementById('tq-my-score');
    const qBadge = document.getElementById('tq-qcount-badge');
    const setterNameEl = document.getElementById('tq-setter-name');
    const mainEl = document.getElementById('tq-status-main');
    const subEl = document.getElementById('tq-status-sub');

    const setter = _getCurrentSetter();
    const setterName = setter ? setter.name : '출제자';

    if (roundBadge) roundBadge.textContent = `Round ${round}/${totalRounds}`;
    if (scoreEl) scoreEl.textContent = `내 점수: ${_getMyScore()}점`;
    if (qBadge) qBadge.textContent = `질문 ${questionCount}/${MAX_QUESTIONS}`;
    if (setterNameEl) {
      setterNameEl.textContent = _isActualSetter()
        ? '내가 출제자'
        : `${setterName} 출제`;
    }

    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      const activeTurnId = (phase === 'asking')
        ? (currentAskerId || null)
        : ((phase === 'setting' || phase === 'answering') ? (setter ? setter.id : null) : null);
      window.App.updateInGameTurn(activeTurnId);
    }

    if (!mainEl || !subEl) return;

    if (phase === 'setting') {
      if (_canActAsSetter()) {
        const prefix = (_isDevMode() && !_isActualSetter()) ? `[DEV · ${setterName}] ` : '';
        mainEl.innerHTML = `<i class="fa-solid fa-pen-nib tq-ico-accent"></i> ${prefix}정답을 입력해 주세요!`;
        subEl.textContent = '주제를 고르고 다른 플레이어들이 맞힐 정답 단어를 적어주세요.';
      } else {
        mainEl.innerHTML = `<i class="fa-solid fa-hourglass-half tq-ico-sky"></i> <b>${_escapeHtml(setterName)}</b>님이 정답을 정하는 중...`;
        subEl.textContent = '정답이 설정되면 한 사람씩 돌아가며 질문할 수 있어요!';
      }
      return;
    }

    if (phase === 'asking' || phase === 'answering') {
      const catBadge = `<span class="tq-cat-chip"><i class="fa-solid fa-tag"></i> ${_escapeHtml(category || '자유')}</span>`;
      const showSecret = (_isActualSetter() || _isDevMode()) && secretAnswer;
      const secretHtml = showSecret
        ? `<button type="button" class="tq-secret-pill" id="tq-btn-toggle-secret" title="정답 보기/가리기">
             <i class="fa-solid ${isAnswerMasked ? 'fa-eye' : 'fa-eye-slash'}"></i>
             <span>정답: <b>${isAnswerMasked ? '•••' : _escapeHtml(secretAnswer)}</b></span>
           </button>`
        : '';

      if (phase === 'asking') {
        const isMyTurn = _isActualAsker();
        const turnText = isMyTurn
          ? `<span class="tq-turn-accent">내 질문 차례!</span>`
          : `<b>${_escapeHtml(currentAskerName || '플레이어')}</b>님의 질문 차례`;
        mainEl.innerHTML = `${catBadge} ${turnText} ${secretHtml}`;
        subEl.textContent = showSecret
          ? '질문이 들어오면 아래 O / X 버튼으로 답해주세요. (빠르게 맞힐수록 고득점)'
          : '질문을 보내거나 바로 정답을 외쳐보세요! (빨리 맞힐수록 300점 → 100점)';
      } else {
        const pName = pendingQuestion ? pendingQuestion.askerName : currentAskerName;
        mainEl.innerHTML = `${catBadge} <b>${_escapeHtml(setterName)}</b>님이 O / X 답변 중... ${secretHtml}`;
        subEl.textContent = _canActAsSetter()
          ? `${pName}님의 질문에 O, X, ?, 정답! 버튼으로 답해주세요.`
          : `${pName}님의 질문에 대한 출제자의 답변을 기다리고 있어요.`;
      }

      const toggleBtn = document.getElementById('tq-btn-toggle-secret');
      if (toggleBtn) {
        toggleBtn.addEventListener('click', () => {
          isAnswerMasked = !isAnswerMasked;
          _updateHeaderUI();
          _renderInputArea();
        });
      }
      return;
    }

    if (phase === 'round_end' && roundEndSummary) {
      const safeAns = _escapeHtml(roundEndSummary.answer || revealedAnswer || '');
      const isFinal = round >= totalRounds;
      if (roundEndSummary.reason === 'correct') {
        mainEl.innerHTML = `<span class="tq-reveal-correct"><i class="fa-solid fa-crown tq-ico-gold"></i> 정답: [<b>${safeAns}</b>]</span>`;
        subEl.innerHTML = `<b>${_escapeHtml(roundEndSummary.winnerName)}</b>님 정답! <b>+${roundEndSummary.scoreGain}점</b> 획득 (${isFinal ? '잠시 후 최종 순위 발표!' : '잠시 후 다음 라운드 시작'})`;
      } else if (roundEndSummary.reason === 'exhausted') {
        mainEl.innerHTML = `<span class="tq-reveal-fail"><i class="fa-solid fa-flag-checkered"></i> 20고개 실패! 정답은 [<b>${safeAns}</b>]</span>`;
        subEl.innerHTML = roundEndSummary.setterBonus > 0
          ? `출제자 방어 성공! <b>+${roundEndSummary.setterBonus}점</b> (${isFinal ? '최종 순위 발표 중...' : '잠시 후 다음 라운드 시작'})`
          : (isFinal ? '잠시 후 최종 순위를 발표합니다...' : '잠시 후 다음 라운드가 시작됩니다...');
      } else {
        mainEl.innerHTML = `<span class="tq-reveal-fail">출제자가 퇴장하여 라운드가 종료되었습니다.</span>`;
        subEl.textContent = isFinal ? '최종 순위를 집계합니다...' : '잠시 후 다음 라운드가 시작됩니다...';
      }
      return;
    }

    if (phase === 'game_over') {
      mainEl.innerHTML = `<i class="fa-solid fa-trophy tq-ico-gold"></i> 스무고개 게임 종료!`;
      subEl.textContent = '최종 점수를 집계하고 있습니다...';
    }
  }

  function _updateTimerUI(sec) {
    const safeSec = Math.max(0, Math.floor(Number(sec) || 0));
    const textEl = document.getElementById('tq-timer-text');
    const badgeEl = document.getElementById('tq-timer-badge');
    const fillEl = document.getElementById('tq-timer-gauge-fill');

    if (textEl) textEl.textContent = String(safeSec);

    const pct = maxTimeForPhase > 0 ? Math.max(0, Math.min(100, (safeSec / maxTimeForPhase) * 100)) : 0;
    if (fillEl) {
      fillEl.style.width = `${pct}%`;
      fillEl.className = 'tq-timer-gauge-fill';
      if (safeSec <= 5) fillEl.classList.add('is-critical');
      else if (safeSec <= 12) fillEl.classList.add('is-warning');
    }
    if (badgeEl) {
      badgeEl.className = 'tq-timer-badge';
      if (safeSec <= 5) badgeEl.classList.add('is-critical');
      else if (safeSec <= 12) badgeEl.classList.add('is-warning');
    }
    if (safeSec <= 5 && safeSec > 0 && (phase === 'setting' || phase === 'asking' || phase === 'answering')) {
      _playSfx('playTick');
    }
  }

  function _updateDotsUI() {
    const dotsBar = document.getElementById('tq-dots-bar');
    if (!dotsBar) return;

    if (phase === 'setting') {
      dotsBar.classList.add('hidden');
      return;
    }
    dotsBar.classList.remove('hidden');

    const answeredByNum = new Map();
    qaLog.forEach(entry => {
      if (entry && entry.num) answeredByNum.set(entry.num, entry.verdict);
    });

    let html = '';
    for (let i = 1; i <= MAX_QUESTIONS; i++) {
      const verdict = answeredByNum.get(i);
      if (verdict && VERDICT_META[verdict]) {
        const meta = VERDICT_META[verdict];
        const txt = verdict === 'CORRECT' ? '★' : (verdict === 'WRONG' ? '×' : meta.label);
        html += `<span class="tq-dot ${meta.cls}" title="#${i} ${meta.sub}">${txt}</span>`;
      } else if (pendingQuestion && pendingQuestion.num === i) {
        html += `<span class="tq-dot is-pending" title="#${i} 답변 대기 중">${i}</span>`;
      } else if (phase === 'asking' && i === questionCount + 1) {
        html += `<span class="tq-dot is-current" title="#${i} 현재 질문">${i}</span>`;
      } else {
        html += `<span class="tq-dot" title="#${i}">${i}</span>`;
      }
    }
    dotsBar.innerHTML = html;
  }

  function _renderSetupArea() {
    const area = document.getElementById('tq-setup-area');
    const logSection = document.getElementById('tq-log-section');
    if (!area) return;

    if (phase !== 'setting') {
      area.classList.add('hidden');
      if (logSection) logSection.classList.remove('hidden');
      return;
    }

    area.classList.remove('hidden');
    if (logSection) logSection.classList.add('hidden');

    const setter = _getCurrentSetter();
    const setterName = setter ? setter.name : '출제자';

    if (!_canActAsSetter()) {
      area.innerHTML = `
        <div class="tq-waiting-card">
          <div class="tq-waiting-icon"><i class="fa-solid fa-circle-question"></i></div>
          <h3 class="tq-waiting-title">${_escapeHtml(setterName)}님이 출제 준비 중</h3>
          <p class="tq-waiting-desc">
            출제자가 비밀 정답을 입력하면 스무고개가 시작됩니다.<br>
            질문은 한 사람씩 차례대로 보내고, 출제자는 O / X로 답합니다!
          </p>
          <div class="tq-rule-pills">
            <span><i class="fa-solid fa-list-ol"></i> 최대 20개 질문</span>
            <span><i class="fa-solid fa-trophy"></i> 빠를수록 고득점 (최대 300점)</span>
          </div>
        </div>
      `;
      return;
    }

    const chipHtml = CATEGORIES.map(cat => {
      const active = cat === selectedSetupCategory ? 'active' : '';
      return `<button type="button" class="tq-cat-select-btn ${active}" data-cat="${_escapeHtml(cat)}">${_escapeHtml(cat)}</button>`;
    }).join('');

    area.innerHTML = `
      <div class="tq-setup-box">
        <div class="tq-setup-title">
          <i class="fa-solid fa-lock"></i>
          <span>비밀 정답 입력 ${_isDevMode() && !_isActualSetter() ? `<small>(DEV · ${ _escapeHtml(setterName) })</small>` : ''}</span>
        </div>
        <p class="tq-setup-desc">정답은 나(출제자)에게만 보입니다. 다른 참가자가 20번의 질문 안에 맞히도록 주제를 골라보세요!</p>

        <div class="tq-setup-label">주제 힌트</div>
        <div class="tq-cat-grid" id="tq-cat-grid">${chipHtml}</div>

        <div class="tq-setup-label tq-setup-label-spaced">비밀 정답 단어 (1~20자)</div>
        <div class="tq-setup-input-row">
          <input type="text" id="tq-secret-input" class="tq-text-input" maxlength="20" placeholder="예: 펭귄, 김치찌개, 우산..." autocomplete="off" />
          <button type="button" class="btn btn-outline tq-btn-random" id="tq-btn-random-word" title="랜덤 단어 채우기">
            <i class="fa-solid fa-dice"></i>
            <span>추천</span>
          </button>
        </div>
        <button type="button" class="btn btn-primary tq-btn-start-round" id="tq-btn-confirm-answer">
          <i class="fa-solid fa-paper-plane"></i>
          <span>정답 확정하고 시작</span>
        </button>
      </div>
    `;

    const secretInput = document.getElementById('tq-secret-input');
    const confirmBtn = document.getElementById('tq-btn-confirm-answer');
    const randomBtn = document.getElementById('tq-btn-random-word');

    area.querySelectorAll('.tq-cat-select-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        selectedSetupCategory = btn.getAttribute('data-cat') || '자유';
        area.querySelectorAll('.tq-cat-select-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        _playSfx('playClick');
      });
    });

    if (randomBtn) {
      randomBtn.addEventListener('click', () => {
        const pick = _pickRandomFallback();
        selectedSetupCategory = pick.category;
        area.querySelectorAll('.tq-cat-select-btn').forEach(b => {
          b.classList.toggle('active', b.getAttribute('data-cat') === selectedSetupCategory);
        });
        if (secretInput) secretInput.value = pick.word;
        _playSfx('playClick');
      });
    }

    const doConfirm = () => {
      if (!secretInput || phase !== 'setting' || isGameOver) return;
      const ans = secretInput.value.trim().slice(0, 20);
      if (!ans) {
        _playSfx('playError');
        secretInput.focus();
        secretInput.classList.add('is-shake');
        setTimeout(() => secretInput.classList.remove('is-shake'), 350);
        return;
      }
      _clientSetAnswer(ans, selectedSetupCategory);
    };

    if (confirmBtn) confirmBtn.addEventListener('click', doConfirm);
    if (secretInput) {
      secretInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) doConfirm();
      });
      if (window.innerWidth > 640) {
        setTimeout(() => { if (secretInput.isConnected) secretInput.focus(); }, 80);
      }
    }
  }

  function _renderPendingArea() {
    const area = document.getElementById('tq-pending-area');
    if (!area) return;

    if (phase !== 'answering' || !pendingQuestion) {
      area.classList.add('hidden');
      area.innerHTML = '';
      return;
    }

    area.classList.remove('hidden');
    const canAnswer = _canActAsSetter();
    const qNum = pendingQuestion.num;
    const safeName = _escapeHtml(pendingQuestion.askerName);
    const safeText = _escapeHtml(pendingQuestion.text);

    if (canAnswer) {
      const secretInline = secretAnswer
        ? `<span class="tq-pending-secret">내 정답: <b>${isAnswerMasked ? '•••' : _escapeHtml(secretAnswer)}</b></span>`
        : '';
      area.innerHTML = `
        <div class="tq-pending-card is-actionable">
          <div class="tq-pending-meta">
            <span class="tq-qnum-pill">Q${qNum}</span>
            <strong>${safeName}</strong>님의 질문
            ${secretInline}
          </div>
          <div class="tq-pending-text">“${safeText}”</div>
          <div class="tq-ox-grid">
            <button type="button" class="tq-ox-btn is-o" data-verdict="O">
              <span class="tq-ox-symbol">O</span>
              <span class="tq-ox-label">맞아요</span>
            </button>
            <button type="button" class="tq-ox-btn is-x" data-verdict="X">
              <span class="tq-ox-symbol">X</span>
              <span class="tq-ox-label">아니에요</span>
            </button>
          </div>
          <div class="tq-ox-subrow">
            <button type="button" class="tq-ox-subbtn is-q" data-verdict="Q">
              <i class="fa-solid fa-question"></i> 애매해요
            </button>
            <button type="button" class="tq-ox-subbtn is-correct" data-verdict="CORRECT">
              <i class="fa-solid fa-crown"></i> 정답이에요!
            </button>
          </div>
        </div>
      `;

      area.querySelectorAll('[data-verdict]').forEach(btn => {
        btn.addEventListener('click', () => {
          const v = btn.getAttribute('data-verdict');
          if (v) _clientSubmitVerdict(v);
        });
      });
    } else {
      const setter = _getCurrentSetter();
      area.innerHTML = `
        <div class="tq-pending-card">
          <div class="tq-pending-meta">
            <span class="tq-qnum-pill">Q${qNum}</span>
            <strong>${safeName}</strong>님의 질문
          </div>
          <div class="tq-pending-text">“${safeText}”</div>
          <div class="tq-pending-wait">
            <i class="fa-solid fa-circle-notch fa-spin"></i>
            <span>${_escapeHtml(setter ? setter.name : '출제자')}님이 O / X 버튼으로 답변 중...</span>
          </div>
        </div>
      `;
    }
  }

  function _renderLogArea() {
    const listEl = document.getElementById('tq-log-list');
    const remainEl = document.getElementById('tq-log-remain');
    if (remainEl) {
      remainEl.textContent = `남은 질문 ${Math.max(0, MAX_QUESTIONS - questionCount)}회`;
    }
    if (!listEl) return;

    if (qaLog.length === 0) {
      listEl.innerHTML = `
        <div class="tq-log-empty">
          <i class="fa-regular fa-comment-dots"></i>
          <span>아직 질문이 없습니다. 첫 번째 질문을 보내보세요!</span>
        </div>
      `;
      return;
    }

    listEl.innerHTML = qaLog.map(entry => {
      const meta = VERDICT_META[entry.verdict] || VERDICT_META.Q;
      const numLabel = entry.num ? `Q${entry.num}` : '패스';
      return `
        <div class="tq-log-item ${meta.cls}">
          <span class="tq-log-num">${numLabel}</span>
          <div class="tq-log-body">
            <span class="tq-log-asker">${_escapeHtml(entry.askerName)}</span>
            <span class="tq-log-text">${_escapeHtml(entry.text)}</span>
          </div>
          <span class="tq-log-verdict ${meta.cls}">
            ${entry.verdict === 'O' || entry.verdict === 'X' || entry.verdict === 'Q'
              ? _escapeHtml(meta.label)
              : `<i class="${meta.icon}"></i> ${_escapeHtml(meta.label)}`}
          </span>
        </div>
      `;
    }).join('');

    listEl.scrollTop = listEl.scrollHeight;
  }

  function _renderInputArea() {
    const card = document.getElementById('tq-input-card');
    if (!card) return;

    if (phase === 'setting' || phase === 'round_end' || phase === 'game_over') {
      card.classList.add('hidden');
      card.innerHTML = '';
      return;
    }

    card.classList.remove('hidden');

    if (_isSpectator()) {
      card.innerHTML = `<div class="tq-bar-notice"><i class="fa-solid fa-eye"></i> 관전 모드 — 실시간으로 질문과 O / X 답변을 관전 중입니다.</div>`;
      return;
    }

    if (phase === 'answering') {
      card.innerHTML = `<div class="tq-bar-notice"><i class="fa-solid fa-hand-pointer"></i> ${_canActAsSetter() ? '위 카드의 O / X 버튼으로 답변해 주세요!' : '출제자가 O / X로 답변한 뒤 다음 질문 차례로 넘어갑니다.'}</div>`;
      return;
    }

    // phase === 'asking'
    if (!_isDevMode() && _isActualSetter()) {
      card.innerHTML = `
        <div class="tq-bar-notice is-setter">
          <i class="fa-solid fa-lightbulb"></i>
          <span><b>${_escapeHtml(currentAskerName)}</b>님의 질문을 기다리는 중입니다. (내 정답: <b>${isAnswerMasked ? '•••' : _escapeHtml(secretAnswer)}</b>)</span>
        </div>
      `;
      return;
    }

    if (!_canActAsAsker()) {
      card.innerHTML = `
        <div class="tq-bar-notice">
          <i class="fa-solid fa-hourglass-half"></i>
          <span><b>${_escapeHtml(currentAskerName)}</b>님이 질문할 차례입니다. 잠시 기다려 주세요!</span>
        </div>
      `;
      return;
    }

    const askOrder = _getAskOrder();
    const devBarHtml = _isDevMode()
      ? `<div class="tq-dev-row">
           <span class="tq-dev-badge">DEV</span>
           <select id="tq-dev-asker-select" class="tq-dev-select">
             ${askOrder.map(p => `<option value="${_escapeHtml(p.id)}" ${String(p.id) === String(currentAskerId) ? 'selected' : ''}>${_escapeHtml(p.name)}</option>`).join('')}
           </select>
           <button type="button" class="btn btn-outline btn-sm" id="tq-dev-fill-answer" title="정답 자동 입력">정답 채우기</button>
         </div>`
      : '';

    card.innerHTML = `
      ${devBarHtml}
      <div class="tq-ask-row">
        <input type="text" id="tq-ask-input" class="tq-text-input" maxlength="60" placeholder="질문을 입력하거나 정답을 맞혀보세요! (예: 먹을 수 있나요?)" autocomplete="off" />
        <button type="button" class="btn btn-primary tq-btn-send" id="tq-btn-send-ask">
          <i class="fa-solid fa-paper-plane"></i>
          <span>질문</span>
        </button>
        <button type="button" class="btn tq-btn-guess" id="tq-btn-send-guess" title="정답 도전 (틀리면 질문 1회 차감)">
          <i class="fa-solid fa-bullseye"></i>
          <span>정답!</span>
        </button>
      </div>
    `;

    const inputEl = document.getElementById('tq-ask-input');
    const askBtn = document.getElementById('tq-btn-send-ask');
    const guessBtn = document.getElementById('tq-btn-send-guess');
    const devFillBtn = document.getElementById('tq-dev-fill-answer');

    const submitMode = (mode) => {
      if (!inputEl || phase !== 'asking' || isGameOver) return;
      const text = inputEl.value.trim().slice(0, 60);
      if (!text) {
        _playSfx('playError');
        inputEl.focus();
        return;
      }
      inputEl.value = '';
      _clientSubmitAsk(text, mode);
    };

    if (askBtn) askBtn.addEventListener('click', () => submitMode('ask'));
    if (guessBtn) guessBtn.addEventListener('click', () => submitMode('guess'));
    if (inputEl) {
      inputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) submitMode('ask');
      });
      if (window.innerWidth > 640) {
        setTimeout(() => { if (inputEl.isConnected) inputEl.focus(); }, 60);
      }
    }
    if (devFillBtn && inputEl) {
      devFillBtn.addEventListener('click', () => {
        inputEl.value = secretAnswer || '';
        inputEl.focus();
      });
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     호스트(Host) 권한 게임 진행 루틴
     ═══════════════════════════════════════════════════════════════ */
  function _startHostTimer(seconds, onExpire) {
    if (hostTimerInterval) clearInterval(hostTimerInterval);
    timeLeft = seconds;
    maxTimeForPhase = seconds;
    _updateTimerUI(timeLeft);

    hostTimerInterval = setInterval(() => {
      if (isGameOver) {
        clearInterval(hostTimerInterval);
        hostTimerInterval = null;
        return;
      }
      timeLeft = Math.max(0, timeLeft - 1);
      if (!_isDevMode()) {
        P2P.send({ type: 'TQ_TIMER_TICK', phase, timeLeft });
      }
      _updateTimerUI(timeLeft);

      if (timeLeft <= 0) {
        clearInterval(hostTimerInterval);
        hostTimerInterval = null;
        if (typeof onExpire === 'function') onExpire();
      }
    }, 1000);
  }

  function _hostStartSettingPhase() {
    if (!isHost || isGameOver) return;
    if (round > totalRounds) {
      _hostEndGame();
      return;
    }

    isTransitioning = false;
    secretAnswer = '';
    revealedAnswer = '';
    category = '자유';
    selectedSetupCategory = '자유';
    isAnswerMasked = false;
    setterTimedOut = false;
    questionCount = 0;
    askerCursor = 0;
    pendingQuestion = null;
    qaLog = [];
    roundEndSummary = null;

    setterIdx = _getSafeSetterIdx();
    const setter = _getCurrentSetter();
    if (!setter) return;

    const pkt = {
      type: 'TQ_PHASE_SETTING',
      round,
      totalRounds,
      setterIdx,
      setterId: setter.id,
      setterName: setter.name,
      scores,
      timeLeft: SET_ANSWER_TIME
    };
    if (!_isDevMode()) P2P.send(pkt);
    _applySettingPhase(pkt);

    _startHostTimer(SET_ANSWER_TIME, () => {
      if (phase !== 'setting' || isGameOver) return;
      const fallback = _pickRandomFallback();
      setterTimedOut = true;
      _hostBeginQuestions(fallback.word, fallback.category, true);
    });
  }

  function _hostBeginQuestions(answer, cat, isAutoFallback = false) {
    if (!isHost || isGameOver || phase !== 'setting') return;
    const cleanAnswer = String(answer || '').trim().slice(0, 20);
    if (!cleanAnswer) return;

    secretAnswer = cleanAnswer;
    category = (cat && String(cat).trim()) ? String(cat).trim().slice(0, 16) : '자유';
    setterTimedOut = Boolean(isAutoFallback);
    askerCursor = 0;
    questionCount = 0;
    pendingQuestion = null;
    qaLog = [];

    const setter = _getCurrentSetter();
    const askOrder = _getAskOrder();
    const firstAsker = askOrder[0];

    const pkt = {
      type: 'TQ_ROUND_START',
      round,
      totalRounds,
      setterIdx,
      setterId: setter.id,
      setterName: setter.name,
      category,
      currentAskerId: firstAsker.id,
      currentAskerName: firstAsker.name,
      questionCount: 0,
      maxQuestions: MAX_QUESTIONS,
      scores,
      timeLeft: ASK_TIME,
      autoFallback: Boolean(isAutoFallback)
    };
    // 보안: 게스트 브로드캐스트에는 secretAnswer 절대 미포함!
    if (!_isDevMode()) P2P.send(pkt);
    _applyRoundStart(pkt);

    _startHostTimer(ASK_TIME, () => {
      if (phase !== 'asking' || isGameOver) return;
      _hostHandleAskTimeout();
    });
  }

  function _advanceAsker() {
    const askOrder = _getAskOrder();
    if (askOrder.length === 0) return null;
    askerCursor = (askerCursor + 1) % askOrder.length;
    return askOrder[askerCursor];
  }

  function _hostHandleAskTimeout() {
    if (!isHost || phase !== 'asking' || isGameOver) return;
    const timedOutId = currentAskerId;
    const timedOutName = currentAskerName;
    const next = _advanceAsker();
    if (!next) return;

    const pkt = {
      type: 'TQ_ASK_TIMEOUT',
      askerId: timedOutId,
      askerName: timedOutName,
      nextAskerId: next.id,
      nextAskerName: next.name,
      timeLeft: ASK_TIME
    };
    if (!_isDevMode()) P2P.send(pkt);
    _applyAskTimeout(pkt);

    _startHostTimer(ASK_TIME, () => {
      if (phase !== 'asking' || isGameOver) return;
      _hostHandleAskTimeout();
    });
  }

  function _hostProcessAsk(askerId, askerName, rawText, mode) {
    if (!isHost || isGameOver || phase !== 'asking') return;
    const text = String(rawText || '').trim().slice(0, 60);
    if (!text) return;

    const safeMode = (mode === 'guess') ? 'guess' : 'ask';
    const normGuess = _normalizeAnswer(text);
    const normSecret = _normalizeAnswer(secretAnswer);
    const nextQNum = questionCount + 1;

    // 1) 정답과 정확히 일치 -> 즉시 정답 처리!
    if (normSecret && normGuess === normSecret) {
      const entry = { num: nextQNum, askerId, askerName, text, verdict: 'CORRECT' };
      _hostFinishRoundCorrect(askerId, askerName, nextQNum, entry);
      return;
    }

    // 2) '정답!' 도전 모드였으나 오답 -> 바로 오답 처리 & 턴 이동
    if (safeMode === 'guess') {
      const entry = { num: nextQNum, askerId, askerName, text, verdict: 'WRONG' };
      questionCount = nextQNum;
      if (questionCount >= MAX_QUESTIONS) {
        _hostFinishRoundExhausted(entry);
        return;
      }
      const next = _advanceAsker();
      const pkt = {
        type: 'TQ_QUESTION_ANSWERED',
        entry,
        questionCount,
        maxQuestions: MAX_QUESTIONS,
        nextAskerId: next ? next.id : askerId,
        nextAskerName: next ? next.name : askerName,
        timeLeft: ASK_TIME
      };
      if (!_isDevMode()) P2P.send(pkt);
      _applyQuestionAnswered(pkt);
      _startHostTimer(ASK_TIME, () => {
        if (phase !== 'asking' || isGameOver) return;
        _hostHandleAskTimeout();
      });
      return;
    }

    // 3) 일반 질문 -> 출제자 O / X 답변 대기 상태로 전환
    const pending = { num: nextQNum, askerId, askerName, text, mode: 'ask' };
    const pkt = {
      type: 'TQ_QUESTION_PENDING',
      pending,
      questionCount,
      maxQuestions: MAX_QUESTIONS,
      timeLeft: ANSWER_TIME
    };
    if (!_isDevMode()) P2P.send(pkt);
    _applyQuestionPending(pkt);

    _startHostTimer(ANSWER_TIME, () => {
      if (phase !== 'answering' || isGameOver) return;
      _hostProcessVerdict('Q');
    });
  }

  function _hostProcessVerdict(verdict) {
    if (!isHost || isGameOver || phase !== 'answering' || !pendingQuestion) return;
    const allowed = ['O', 'X', 'Q', 'CORRECT'];
    const safeV = allowed.includes(verdict) ? verdict : 'Q';
    const pq = pendingQuestion;

    if (safeV === 'CORRECT') {
      const entry = { num: pq.num, askerId: pq.askerId, askerName: pq.askerName, text: pq.text, verdict: 'CORRECT' };
      _hostFinishRoundCorrect(pq.askerId, pq.askerName, pq.num, entry);
      return;
    }

    const entry = { num: pq.num, askerId: pq.askerId, askerName: pq.askerName, text: pq.text, verdict: safeV };
    questionCount = pq.num;

    if (questionCount >= MAX_QUESTIONS) {
      _hostFinishRoundExhausted(entry);
      return;
    }

    const next = _advanceAsker();
    const pkt = {
      type: 'TQ_QUESTION_ANSWERED',
      entry,
      questionCount,
      maxQuestions: MAX_QUESTIONS,
      nextAskerId: next ? next.id : pq.askerId,
      nextAskerName: next ? next.name : pq.askerName,
      timeLeft: ASK_TIME
    };
    if (!_isDevMode()) P2P.send(pkt);
    _applyQuestionAnswered(pkt);

    _startHostTimer(ASK_TIME, () => {
      if (phase !== 'asking' || isGameOver) return;
      _hostHandleAskTimeout();
    });
  }

  function _hostFinishRoundCorrect(winnerId, winnerName, qNum, entry) {
    if (isTransitioning || isGameOver) return;
    isTransitioning = true;
    _clearAllTimers();

    questionCount = qNum;
    const gain = _calcCorrectScore(qNum);
    scores[winnerId] = (scores[winnerId] || 0) + gain;

    const pkt = {
      type: 'TQ_ROUND_END',
      reason: 'correct',
      answer: secretAnswer,
      winnerId,
      winnerName,
      scoreGain: gain,
      setterBonus: 0,
      scores,
      questionCount,
      isFinalRound: round >= totalRounds,
      entry
    };
    if (!_isDevMode()) P2P.send(pkt);
    _applyRoundEnd(pkt);
  }

  function _hostFinishRoundExhausted(entry) {
    if (isTransitioning || isGameOver) return;
    isTransitioning = true;
    _clearAllTimers();

    const setter = _getCurrentSetter();
    const bonus = setterTimedOut ? 0 : 50;
    if (setter && bonus > 0) {
      scores[setter.id] = (scores[setter.id] || 0) + bonus;
    }

    const pkt = {
      type: 'TQ_ROUND_END',
      reason: 'exhausted',
      answer: secretAnswer,
      winnerId: setter ? setter.id : '',
      winnerName: setter ? setter.name : '',
      scoreGain: 0,
      setterBonus: bonus,
      scores,
      questionCount,
      isFinalRound: round >= totalRounds,
      entry
    };
    if (!_isDevMode()) P2P.send(pkt);
    _applyRoundEnd(pkt);
  }

  function _hostAdvanceRound() {
    if (!isHost || isGameOver) return;
    round += 1;
    if (round > totalRounds) {
      _hostEndGame();
      return;
    }
    setterIdx = (setterIdx + 1) % players.length;
    _hostStartSettingPhase();
  }

  function _hostEndGame() {
    if (!isHost || isGameOver) return;
    _clearAllTimers();
    const ranked = [...players].sort((a, b) => (scores[b.id] || 0) - (scores[a.id] || 0));
    const winner = ranked[0] || players[0];
    const pkt = {
      type: 'TQ_GAME_OVER',
      winnerId: winner ? winner.id : '',
      scores
    };
    if (!_isDevMode()) P2P.send(pkt);
    _applyGameOver(pkt);
  }

  /* ═══════════════════════════════════════════════════════════════
     클라이언트 액션 송신
     ═══════════════════════════════════════════════════════════════ */
  function _clientSetAnswer(answer, cat) {
    if (phase !== 'setting' || isGameOver || !_canActAsSetter()) return;
    // 출제자 본인 로컬에만 즉시 보관 (게스트 브로드캐스트 방지)
    secretAnswer = answer;
    category = cat || '자유';
    _playSfx('playWordSubmit');

    if (isHost) {
      _hostBeginQuestions(answer, cat, false);
    } else {
      P2P.send({ type: 'TQ_SET_ANSWER', answer, category: cat || '자유' });
    }
  }

  function _clientSubmitAsk(text, mode) {
    if (phase !== 'asking' || isGameOver || !_canActAsAsker()) return;
    _playSfx('playWordSubmit');

    if (_isDevMode()) {
      const sel = document.getElementById('tq-dev-asker-select');
      const askOrder = _getAskOrder();
      const chosenId = sel ? sel.value : currentAskerId;
      const actor = askOrder.find(p => String(p.id) === String(chosenId)) || askOrder[0] || players[0];
      if (!actor) return;
      _hostProcessAsk(actor.id, actor.name, text, mode);
      return;
    }

    if (isHost) {
      const me = players.find(p => String(p.id) === String(myId)) || { id: myId, name: _context.myNickname || '나' };
      _hostProcessAsk(me.id, me.name, text, mode);
    } else {
      P2P.send({ type: 'TQ_SUBMIT_ASK', text, mode });
    }
  }

  function _clientSubmitVerdict(verdict) {
    if (phase !== 'answering' || isGameOver || !_canActAsSetter()) return;
    if (isHost) {
      _hostProcessVerdict(verdict);
    } else {
      P2P.send({ type: 'TQ_SUBMIT_VERDICT', verdict });
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     상태 적용 (호스트/게스트 공통 렌더)
     ═══════════════════════════════════════════════════════════════ */
  function _applySettingPhase(data) {
    phase = 'setting';
    round = Number(data.round) || round;
    totalRounds = Number(data.totalRounds) || totalRounds;
    setterIdx = (typeof data.setterIdx === 'number') ? data.setterIdx : setterIdx;
    if (data.scores) scores = data.scores;
    secretAnswer = '';
    revealedAnswer = '';
    pendingQuestion = null;
    qaLog = [];
    questionCount = 0;
    roundEndSummary = null;
    timeLeft = (typeof data.timeLeft === 'number') ? data.timeLeft : SET_ANSWER_TIME;
    maxTimeForPhase = SET_ANSWER_TIME;
    _clearAllSpeechBubbles();
    _updateAllUI();
    _playSfx('playDing');
  }

  function _applyRoundStart(data) {
    phase = 'asking';
    round = Number(data.round) || round;
    totalRounds = Number(data.totalRounds) || totalRounds;
    setterIdx = (typeof data.setterIdx === 'number') ? data.setterIdx : setterIdx;
    category = data.category || '자유';
    currentAskerId = String(data.currentAskerId || '');
    currentAskerName = data.currentAskerName || '플레이어';
    questionCount = Number(data.questionCount) || 0;
    pendingQuestion = null;
    qaLog = [];
    roundEndSummary = null;
    if (data.scores) scores = data.scores;
    timeLeft = (typeof data.timeLeft === 'number') ? data.timeLeft : ASK_TIME;
    maxTimeForPhase = ASK_TIME;
    // 비출제자는 정답 정보를 받지 않음
    if (!_isActualSetter() && !isHost) {
      secretAnswer = '';
    }
    _updateAllUI();
    _playSfx('playStart');
  }

  function _applyQuestionPending(data) {
    phase = 'answering';
    pendingQuestion = data.pending || null;
    questionCount = (typeof data.questionCount === 'number') ? data.questionCount : questionCount;
    timeLeft = (typeof data.timeLeft === 'number') ? data.timeLeft : ANSWER_TIME;
    maxTimeForPhase = ANSWER_TIME;
    if (pendingQuestion) {
      _showSpeechBubble(pendingQuestion.askerId, pendingQuestion.text, 'ask');
    }
    _updateAllUI();
    if (typeof Sound !== 'undefined' && typeof Sound.play === 'function') Sound.play('quiz.ask');
    else _playSfx('playPop');
  }

  function _applyQuestionAnswered(data) {
    phase = 'asking';
    pendingQuestion = null;
    if (data.entry) {
      qaLog.push(data.entry);
      _showSpeechBubble(data.entry.askerId, `${VERDICT_META[data.entry.verdict]?.label || data.entry.verdict}`, data.entry.verdict);
      if (typeof Sound !== 'undefined' && typeof Sound.play === 'function') {
        if (data.entry.verdict === 'O') Sound.play('quiz.yes');
        else if (data.entry.verdict === 'X' || data.entry.verdict === 'WRONG') Sound.play('quiz.no');
      } else {
        if (data.entry.verdict === 'O') _playSfx('playDing');
        else if (data.entry.verdict === 'X' || data.entry.verdict === 'WRONG') _playSfx('playError');
      }
    }
    questionCount = (typeof data.questionCount === 'number') ? data.questionCount : qaLog.length;
    currentAskerId = String(data.nextAskerId || '');
    currentAskerName = data.nextAskerName || '';
    timeLeft = (typeof data.timeLeft === 'number') ? data.timeLeft : ASK_TIME;
    maxTimeForPhase = ASK_TIME;
    _updateAllUI();
  }

  function _applyAskTimeout(data) {
    qaLog.push({
      num: 0,
      askerId: data.askerId,
      askerName: data.askerName || '플레이어',
      text: '시간 초과로 질문 차례를 넘겼습니다.',
      verdict: 'TIMEOUT'
    });
    currentAskerId = String(data.nextAskerId || '');
    currentAskerName = data.nextAskerName || '';
    timeLeft = (typeof data.timeLeft === 'number') ? data.timeLeft : ASK_TIME;
    maxTimeForPhase = ASK_TIME;
    _updateAllUI();
    if (typeof Sound !== 'undefined' && typeof Sound.play === 'function') Sound.play('quiz.ask');
    else _playSfx('playPop');
  }

  function _applyRoundEnd(data) {
    phase = 'round_end';
    pendingQuestion = null;
    revealedAnswer = data.answer || secretAnswer;
    if (data.scores) scores = data.scores;
    if (typeof data.questionCount === 'number') questionCount = data.questionCount;
    if (data.entry) qaLog.push(data.entry);

    roundEndSummary = {
      reason: data.reason,
      answer: revealedAnswer,
      winnerId: data.winnerId,
      winnerName: data.winnerName,
      scoreGain: Number(data.scoreGain) || 0,
      setterBonus: Number(data.setterBonus) || 0
    };

    if (data.reason === 'correct') {
      if (typeof Sound !== 'undefined' && typeof Sound.play === 'function') Sound.play('quiz.reveal');
      else _playSfx('playWin');
      _showSpeechBubble(data.winnerId, `정답! +${data.scoreGain}점`, 'CORRECT');
    } else {
      if (typeof Sound !== 'undefined' && typeof Sound.play === 'function') Sound.play('quiz.end');
      else _playSfx('playDing');
    }

    _updateAllUI();

    const isFinal = Boolean(data.isFinalRound || round >= totalRounds);
    if (isFinal) {
      _setGameTimeout(() => {
        if (isHost) _hostEndGame();
      }, 2800);
    } else {
      _setGameTimeout(() => {
        _runRoundCountdown(() => {
          if (isHost) _hostAdvanceRound();
        });
      }, 2800);
    }
  }

  function _applyGameOver(data) {
    isGameOver = true;
    phase = 'game_over';
    _clearAllTimers();
    _clearAllSpeechBubbles();
    if (data.scores) scores = data.scores;

    const iWon = String(data.winnerId) === String(myId);
    _playSfx(iWon ? 'playWin' : 'playLose');

    const leaderboard = players.map(p => ({
      id: p.id,
      name: p.name,
      score: (scores && scores[p.id]) || 0
    })).sort((a, b) => b.score - a.score);

    _updateAllUI();
    setTimeout(() => {
      if (_onResult) _onResult(iWon, null, leaderboard);
    }, 1200);
  }

  function _runRoundCountdown(onDone) {
    const ov = document.getElementById('tq-countdown-overlay');
    const numEl = document.getElementById('tq-countdown-number');
    if (!ov || !numEl) {
      if (typeof onDone === 'function') onDone();
      return;
    }

    let n = 3;
    ov.classList.remove('hidden');
    numEl.textContent = String(n);
    _playSfx('playCountdown');

    if (countdownInterval) clearInterval(countdownInterval);
    countdownInterval = setInterval(() => {
      n -= 1;
      if (n > 0) {
        numEl.textContent = String(n);
        _playSfx('playCountdown');
      } else {
        clearInterval(countdownInterval);
        countdownInterval = null;
        ov.classList.add('hidden');
        if (typeof onDone === 'function') onDone();
      }
    }, 800);
  }

  /* ═══════════════════════════════════════════════════════════════
     P2P 메시지 수신 (호스트 발신자 엄격 검증)
     ═══════════════════════════════════════════════════════════════ */
  function _onMessage(data, senderId) {
    if (!data || isGameOver) return;

    switch (data.type) {
      case 'TQ_SET_ANSWER': {
        if (!isHost || phase !== 'setting') break;
        const setter = _getCurrentSetter();
        if (!setter) break;
        if (senderId && senderId !== 'host' && String(senderId) !== String(setter.id)) break;
        _hostBeginQuestions(data.answer, data.category, false);
        break;
      }

      case 'TQ_SUBMIT_ASK': {
        if (!isHost || phase !== 'asking') break;
        const effectiveSender = (senderId && senderId !== 'host') ? String(senderId) : String(myId);
        if (effectiveSender !== String(currentAskerId)) break;
        const actor = players.find(p => String(p.id) === effectiveSender);
        if (!actor) break;
        _hostProcessAsk(actor.id, actor.name, data.text, data.mode);
        break;
      }

      case 'TQ_SUBMIT_VERDICT': {
        if (!isHost || phase !== 'answering') break;
        const setter = _getCurrentSetter();
        if (!setter) break;
        if (senderId && senderId !== 'host' && String(senderId) !== String(setter.id)) break;
        _hostProcessVerdict(data.verdict);
        break;
      }

      case 'TQ_PHASE_SETTING':
        _applySettingPhase(data);
        break;

      case 'TQ_ROUND_START':
        _applyRoundStart(data);
        break;

      case 'TQ_QUESTION_PENDING':
        _applyQuestionPending(data);
        break;

      case 'TQ_QUESTION_ANSWERED':
        _applyQuestionAnswered(data);
        break;

      case 'TQ_ASK_TIMEOUT':
        _applyAskTimeout(data);
        break;

      case 'TQ_TIMER_TICK':
        if (data.phase === phase && typeof data.timeLeft === 'number') {
          timeLeft = data.timeLeft;
          _updateTimerUI(timeLeft);
        }
        break;

      case 'TQ_ROUND_END':
        _applyRoundEnd(data);
        break;

      case 'TQ_GAME_OVER':
        _applyGameOver(data);
        break;

      case 'TQ_SYNC_STATE':
        round = Number(data.round) || round;
        totalRounds = Number(data.totalRounds) || totalRounds;
        setterIdx = (typeof data.setterIdx === 'number') ? data.setterIdx : setterIdx;
        phase = data.phase || phase;
        category = data.category || category;
        currentAskerId = String(data.currentAskerId || '');
        currentAskerName = data.currentAskerName || '';
        questionCount = Number(data.questionCount) || 0;
        pendingQuestion = data.pendingQuestion || null;
        qaLog = Array.isArray(data.qaLog) ? data.qaLog : [];
        if (data.scores) scores = data.scores;
        if (typeof data.timeLeft === 'number') timeLeft = data.timeLeft;
        if (phase === 'round_end' || phase === 'game_over') {
          revealedAnswer = data.revealedAnswer || '';
          roundEndSummary = data.roundEndSummary || null;
        }
        _updateAllUI();
        break;
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     사이드바 역할/점수 & 말풍선
     ═══════════════════════════════════════════════════════════════ */
  function _updateSidebarRoles() {
    const safeIdx = _getSafeSetterIdx();
    players.forEach((p, idx) => {
      const item = document.getElementById(`gsp-item-${idx}`);
      if (!item) return;

      const pScore = (scores && typeof scores[p.id] === 'number') ? scores[p.id] : 0;
      const tagEl = item.querySelector('.gsp-tag');
      if (!tagEl) return;

      const isSetter = (idx === safeIdx);
      const isAsker = (phase === 'asking' && String(p.id) === String(currentAskerId) && !isSetter);

      let roleHtml = '';
      if (isSetter) {
        roleHtml = '<span class="tq-role-setter"><i class="fa-solid fa-lightbulb"></i> 출제자</span>';
      } else if (isAsker) {
        roleHtml = '<span class="tq-role-asker"><i class="fa-solid fa-comment-dots"></i> 질문 차례</span>';
      } else {
        roleHtml = '<span class="tq-role-guess"><i class="fa-solid fa-magnifying-glass"></i> 추리 중</span>';
      }

      const highlightTurn = (phase === 'setting' || phase === 'answering') ? isSetter : isAsker;
      item.classList.toggle('is-current-turn', highlightTurn);

      tagEl.innerHTML = `<span class="tq-role-wrap">${roleHtml}<span class="tq-gsp-score">${pScore}점</span></span>`;
    });
  }

  function _cleanupSidebarBadges() {
    document.querySelectorAll('.tq-gsp-score').forEach(el => el.remove());
  }

  function _showSpeechBubble(playerId, text, kind) {
    const idx = players.findIndex(p => String(p.id) === String(playerId));
    if (idx === -1) return;
    const item = document.getElementById(`gsp-item-${idx}`);
    if (!item) return;

    document.querySelectorAll('.gsp-speech-bubble').forEach(b => {
      if (b.getAttribute('data-bubble-player') === String(playerId)) b.remove();
    });

    const bub = document.createElement('div');
    bub.setAttribute('data-bubble-player', String(playerId));
    const isGood = (kind === 'O' || kind === 'CORRECT');
    const isBad = (kind === 'X' || kind === 'WRONG');
    bub.className = `gsp-speech-bubble fixed-pc ${isGood ? 'correct' : (isBad ? 'wrong' : '')}`;
    bub.textContent = String(text || '').slice(0, 36);

    const rect = item.getBoundingClientRect();
    const idealLeft = rect.right + 10;
    if (idealLeft + 110 > window.innerWidth) {
      bub.style.left = 'auto';
      bub.style.right = '8px';
    } else {
      bub.style.left = `${idealLeft}px`;
    }
    bub.style.top = `${rect.top + rect.height / 2}px`;
    bub.style.transform = 'translateY(-50%)';
    document.body.appendChild(bub);

    setTimeout(() => {
      bub.style.opacity = '0';
      bub.style.transform = 'translateY(-50%) scale(0.85)';
      setTimeout(() => { if (bub.parentNode) bub.remove(); }, 220);
    }, 2400);
  }

  function _clearAllSpeechBubbles() {
    document.querySelectorAll('.gsp-speech-bubble').forEach(b => b.remove());
  }

  function onSidebarRedrawn() {
    _updateSidebarRoles();
  }

  function sendSnapshotTo(targetPeerId) {
    if (!isHost) return;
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
    const idx = players.findIndex(p => String(p.id) === String(playerId));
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
      const isSpectator = !_isDevMode() && !!(_context && _context.isSpectator);
      const iWon = !isSpectator && Boolean(winner && String(winner.id) === String(myId));
      const reason = iWon ? '상대방이 나가서 승리했어요!' : `${winner ? winner.name : '상대방'}님 승리!`;
      setTimeout(() => { _onResult && _onResult(iWon, reason); }, 700);
      return;
    }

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
      if (!_isDevMode()) P2P.send(pkt);
      _applyRoundEnd(pkt);
    } else if (wasAsker && phase === 'asking') {
      const next = _advanceAsker();
      if (next) {
        const pkt = {
          type: 'TQ_ASK_TIMEOUT',
          askerId: playerId,
          askerName: '퇴장한 플레이어',
          nextAskerId: next.id,
          nextAskerName: next.name,
          timeLeft: ASK_TIME
        };
        if (!_isDevMode()) P2P.send(pkt);
        _applyAskTimeout(pkt);
        _startHostTimer(ASK_TIME, () => {
          if (phase !== 'asking' || isGameOver) return;
          _hostHandleAskTimeout();
        });
      }
    } else if (wasAsker && phase === 'answering') {
      pendingQuestion = null;
      const next = _advanceAsker();
      if (next) {
        phase = 'asking';
        const pkt = {
          type: 'TQ_ASK_TIMEOUT',
          askerId: playerId,
          askerName: '퇴장한 플레이어',
          nextAskerId: next.id,
          nextAskerName: next.name,
          timeLeft: ASK_TIME
        };
        if (!_isDevMode()) P2P.send(pkt);
        _applyAskTimeout(pkt);
        _startHostTimer(ASK_TIME, () => {
          if (phase !== 'asking' || isGameOver) return;
          _hostHandleAskTimeout();
        });
      }
    }
  }

  return { init, destroy, sendSnapshotTo, onSidebarRedrawn, removePlayer };
})();

if (typeof window !== 'undefined') window.TwentyQGame = TwentyQGame;
