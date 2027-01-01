/**
 * wordchain.js - 끝말잇기
 * - 전체 시간 150초 (기존 150초), 턴 시간은 전체 시간에 비례
 * - 3라운드 제도: 각 라운드 종료(시간 초과) 시 생존자 승리, 3라운드 중 최다 승리가 최종 승리
 * - 단어 제출 성공 시 1초 연출 동안 타이머 일시정지 (억울한 시간초과 방지)
 * - 라운드 전환 시 단어 목록 및 알림판 완벽 초기화
 * P2P: { type:'wc_word', word, nextTurnIndex, totalTimeLeft, whoName }
 *      { type:'wc_invalid_attempt', word, error, playerName }
 *      { type:'wc_timeout', loserName, loserId }
 *      { type:'wc_round_result', winnerId, winnerName, roundWins, nextRound, startWord }
 *      { type:'wc_final', winnerId, winnerName, roundWins }
 */
const WordchainGame = (() => {
  const DUEUM_MAP = {
    '라': '나', '락': '낙', '란': '난', '랄': '날', '람': '남', '랍': '납', '랑': '낭',
    '래': '내', '랭': '냉', '려': '여', '력': '역', '련': '연', '렬': '열', '렴': '염',
    '렵': '엽', '령': '영', '례': '예', '로': '노', '록': '녹', '론': '논', '롱': '농',
    '뢰': '뇌', '료': '요', '룡': '용', '루': '누', '류': '유', '륙': '육', '륜': '윤',
    '률': '율', '륭': '융', '륵': '늑', '름': '늠', '릉': '능', '리': '이', '린': '인',
    '림': '임', '립': '입',
    '녀': '여', '녁': '역', '년': '연', '념': '염', '녕': '영', '녜': '예', '뇨': '요',
    '뉴': '유', '뉵': '육', '니': '이', '닉': '익', '닐': '일', '님': '임', '닙': '입'
  };

  const TOTAL_GAME_TIME = 150.0; // 전체 게임 시간 (150초)
  let MAX_ROUNDS        = 3;     // 총 라운드 수 (동적 설정)
  const START_WORDS = ['하늘','바다','산','강','꽃','나무','구름','별','달','해','사과','나비','가방','우주','사랑'];

  let containerEl = null;
  let words = [];
  let lastWord = '';
  let usedWords = new Set();
  let gameOver = false;
  let currentTurnIndex = 0;

  let totalTimeLeft = TOTAL_GAME_TIME;
  let currentTurnLimit = 20.0;
  let turnTimeLeft = 20.0;
  let timerInterval = null;
  let lastTickTime = 0;
  let isValidating = false;
  let isTurnTransitioning = false;
  let isRoundEnding = false;

  let currentRound = 1;
  let roundWins    = {}; // { [playerId]: winCount }
  let roundScores  = {}; // { [playerId]: totalScore } — 누적 점수 (글자수 기반)
  let playerScores = {}; // alias for roundScores (점수제 메인 변수)

  let playersList = [];
  let _onResult = null;
  let _context = null;
  const _pendingTimers = new Set();

  function _setGameTimeout(fn, ms) {
    const id = setTimeout(() => {
      _pendingTimers.delete(id);
      fn();
    }, ms);
    _pendingTimers.add(id);
    return id;
  }

  function _clearAllPendingTimers() {
    _pendingTimers.forEach(id => clearTimeout(id));
    _pendingTimers.clear();
  }

  function _isDevMode() {
    return Boolean(_context && _context.isDevMode);
  }

  function _isHost() {
    return Boolean((_context && (_context.isHost || _context.isDevMode)) || P2P.isHost());
  }

  function _getCurrentPlayer() {
    if (!playersList || playersList.length === 0) return null;
    const safeIdx = ((currentTurnIndex % playersList.length) + playersList.length) % playersList.length;
    return playersList[safeIdx] || null;
  }

  function init(container, onResult, context) {
    if (typeof KkutuDict !== 'undefined') { KkutuDict.ensureLoaded(); }
    _stopTimer();
    _clearAllPendingTimers();
    containerEl = container;
    _onResult = onResult;
    _context = context || {};
    MAX_ROUNDS = (_context && typeof _context.targetRounds === 'number') ? Math.max(1, Math.min(20, _context.targetRounds)) : 3;
    currentRound = 1;
    roundWins = {};
    playerScores = {};
    words = [];
    lastWord = '';
    usedWords = new Set();
    gameOver = false;
    currentTurnIndex = 0;
    isValidating = false;
    isTurnTransitioning = false;
    isRoundEnding = false;
    totalTimeLeft = TOTAL_GAME_TIME;
    currentRound = 1;

    playersList = (_context.players && _context.players.length > 0)
      ? [..._context.players]
      : [{ id: 'host', name: '호스트', isHost: true }];

    roundWins = {};
    playerScores = {};
    playersList.forEach(p => { roundWins[p.id] = 0; playerScores[p.id] = 0; });

    const initialWord = _context.startWord || '하늘';
    usedWords.add(initialWord);
    lastWord = initialWord;
    words.push({ word: initialWord, playerName: '시작 단어', playerId: '' });

    container.innerHTML = `
      <div class="wordchain-wrap">
        <!-- 상단 HUD 바: 턴 알림 & 라운드 & 턴 게이지 (통일 규격) -->
        <div class="wc-header-area game-hud-bar is-stacked">
          <div class="game-hud-row">
            <div class="turn-indicator">
              <span class="turn-label" id="wc-turn-label">
                <i class="fa-solid fa-comments"></i>
                <span id="wc-turn-text">턴 준비 중...</span>
              </span>
            </div>
            <div class="game-hud-group">
              ${_isDevMode() ? `<button type="button" id="wc-dev-timeout-btn" class="wc-dev-btn" title="현재 턴 즉시 시간초과 테스트"><i class="fa-solid fa-hourglass-end"></i> 시간초과</button>` : ''}
              <span id="wc-round-badge" class="game-hud-pill is-accent"><i class="fa-solid fa-flag"></i> Round ${currentRound} / ${MAX_ROUNDS}</span>
            </div>
          </div>
          <div class="wc-timer-bars">
            <div class="timer-bar-wrap" title="현재 턴 남은 시간">
              <div class="timer-bar" id="wc-turn-bar" style="width:100%"></div>
            </div>
          </div>
        </div>

        <!-- 🌟 상단 메인 스테이지 (제시어 팝업 디스플레이 + 에러 전광판) -->
        <div class="wordchain-card card wc-stage-card">
          <div class="wc-stage-content">
            <div class="wc-target-display">
              <div class="wc-current-badge">
                <span class="wc-sub-label" id="wc-stage-sub-label">이어받을 글자</span>
                <div class="wc-focus-word-box">
                  <div class="wc-focus-char" id="wc-focus-char">늘</div>
                </div>
              </div>
            </div>

            <!-- 상단 에러 / 실패 메시지 전광판 -->
            <div class="wc-notice-board" id="wc-notice-board"></div>
          </div>

          <!-- 이전 단어 기록 칩 목록 -->
          <div class="wordchain-chain" id="wc-chain"></div>
        </div>

        <!-- 🌟 하단 입력 텍스트 필드 (내 턴: 단어 제출 / 다른 사람 턴: 미리 입력 & 전송 시 채팅 발송) -->
        <div class="wc-bottom-input-bar card" id="wc-bottom-input-bar">
          <div class="wc-input-inner">
            <input type="text" id="wc-input" class="wc-user-input"
              placeholder="단어를 입력하세요..."
              autocomplete="off" spellcheck="false" />
            <button type="button" class="btn btn-primary" id="wc-submit">
              <i class="fa-solid fa-paper-plane"></i>
              <span>전송</span>
            </button>
          </div>
        </div>
      </div>
    `;

    const input = container.querySelector('#wc-input');
    const submit = container.querySelector('#wc-submit');
    const devTimeoutBtn = container.querySelector('#wc-dev-timeout-btn');

    submit.addEventListener('click', _handleSubmit);
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing) _handleSubmit();
    });
    if (devTimeoutBtn) {
      devTimeoutBtn.addEventListener('click', () => {
        if (gameOver || isRoundEnding) return;
        turnTimeLeft = 0;
      });
    }

    _renderChain();
    _updateStageDisplay();
    _updateTurnUI();
    _updateSidebarWins();

    if (typeof Sound !== 'undefined') {
      Sound.startBgm('wordchain');
    }

    _startTurnTimer();

    P2P.offMessage(_onMessage);
    P2P.onMessage(_onMessage);
  }

  function _isActualMyTurn() {
    if (_context && _context.isSpectator && !_isDevMode()) return false;
    const curPlayer = _getCurrentPlayer();
    if (!curPlayer) return false;
    const myId = _context.myId || 'me';
    return (String(curPlayer.id) === String(myId)) || (curPlayer.isHost && _isHost());
  }

  function _isMyTurn() {
    if (_isDevMode()) return true;
    return _isActualMyTurn();
  }

  /* ── 턴 제한시간 계산 ── */
  function _calcTurnLimit() {
    const ratio = Math.max(0.15, totalTimeLeft / TOTAL_GAME_TIME);
    return Math.max(4.0, 20.0 * ratio);
  }

  async function _handleSubmit() {
    if (gameOver || isValidating || isTurnTransitioning) return;
    const input = document.getElementById('wc-input');
    const submit = document.getElementById('wc-submit');
    if (!input) return;
    const rawVal = input.value.trim();
    if (!rawVal) return;

    // 내 턴이 아니거나 라운드 전환 대기 중일 때 전송하면 인게임 채팅으로 발송 (단어 판정 X)
    if (!_isMyTurn() || isRoundEnding) {
      let sent = false;
      if (window.App && typeof window.App.sendGameChatText === 'function') {
        sent = window.App.sendGameChatText(rawVal) !== false;
      } else if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
        const now = new Date();
        const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        P2P.send({
          type: 'chat_msg',
          senderId: P2P.getMyId ? P2P.getMyId() : (_context.myId || 'me'),
          senderName: _context.myNickname || '나',
          isHost: P2P.isHost ? P2P.isHost() : false,
          text: rawVal,
          time: timeStr
        });
        sent = true;
      }
      if (sent) {
        input.value = '';
        input.focus();
      }
      return;
    }

    const lastChar = lastWord[lastWord.length - 1];
    const dueumChar = DUEUM_MAP[lastChar];

    let word = rawVal;
    if (!rawVal.startsWith(lastChar) && (!dueumChar || !rawVal.startsWith(dueumChar))) {
      word = lastChar + rawVal;
    }

    const actor = _getCurrentPlayer();
    const actorName = actor ? actor.name : (_context.myNickname || '나');
    const actorId = actor ? actor.id : (_context.myId || 'me');

    const basicError = _validateBasicWord(word);
    if (basicError) {
      input.value = '';
      _triggerWordError(word, actorName, true, basicError);
      return;
    }

    isValidating = true;
    if (submit) submit.disabled = true;

    const isDictionaryWord = await _checkDictionaryWord(word);
    isValidating = false;

    if (!isDictionaryWord) {
      if (submit) submit.disabled = false;
      input.value = '';
      _triggerWordError(word, actorName, true);
      return;
    }

    input.value = '';
    _triggerWordSuccess(word, actorName, true, actorId);
  }

  /* ── 단어 입력 성공 시: ★ 즉시 타이머 일시정지 ★ 후 1초 팝업 연출 ── */
  function _triggerWordSuccess(word, playerName, isLocal, actorId) {
    // 🌟 핵심: 단어 제출 성공 즉시 타이머 멈춤 (시간초과 억울한 패배 방지)
    _stopTimer();
    isTurnTransitioning = true;
    const submit = document.getElementById('wc-submit');
    if (submit) submit.disabled = true;

    const focusEl = document.getElementById('wc-focus-char');
    const subLabel = document.getElementById('wc-stage-sub-label');

    if (focusEl) {
      focusEl.textContent = word;
      focusEl.className = 'wc-focus-char bounce-pop';
    }
    if (subLabel) {
      subLabel.textContent = `[${playerName}] 제출 완료!`;
    }

    if (typeof Sound !== 'undefined') {
      if (typeof Sound.play === 'function') {
        Sound.play(word.length >= 4 ? 'word.long' : 'word.ok');
      } else {
        Sound.playWordSubmit();
      }
    }

    // 1초 동안 완성 단어를 팡! 띄워준 후 다음 단어로 넘어가면서 새 턴 타이머 시작
    _setGameTimeout(() => {
      if (gameOver) return;
      _addWord(word, playerName, isLocal, null, actorId);
    }, 1000);
  }

  /* ── 오답 입력 시 에러 연출 ── */
  function _triggerWordError(word, playerName, isLocal, customErrorMsg) {
    const focusEl = document.getElementById('wc-focus-char');
    const subLabel = document.getElementById('wc-stage-sub-label');
    const input = document.getElementById('wc-input');

    if (isLocal && input) {
      input.value = '';
    }

    if (focusEl) {
      focusEl.textContent = word;
      focusEl.className = 'wc-focus-char error-bounce';
    }
    if (subLabel) {
      subLabel.textContent = customErrorMsg ? `[${playerName}] ${customErrorMsg}` : `[${playerName}] 사전에 없는 단어!`;
    }

    if (typeof Sound !== 'undefined') {
      if (typeof Sound.play === 'function') {
        const msg = String(customErrorMsg || '');
        Sound.play(msg.includes('중복') || msg.includes('이미') ? 'word.repeat' : 'word.unknown');
      } else {
        Sound.playError();
      }
    }

    if (isLocal && !_isDevMode()) {
      P2P.send({
        type: 'wc_invalid_attempt',
        word: word,
        playerName: playerName,
        error: customErrorMsg || '사전에 없는 단어입니다!'
      });
    }

    _setGameTimeout(() => {
      if (gameOver) return;
      _updateStageDisplay();
      const submit = document.getElementById('wc-submit');
      const curInput = document.getElementById('wc-input');
      if (_isMyTurn()) {
        if (submit) submit.disabled = false;
        if (curInput) curInput.focus();
      }
    }, 900);
  }

  function _validateBasicWord(word) {
    if (word.length < 2) {
      return '2글자 이상의 단어만 입력할 수 있습니다!';
    }

    const koreanOnly = /^[\uAC00-\uD7A3]+$/;
    if (!koreanOnly.test(word)) {
      return '한글 단어만 입력할 수 있습니다!';
    }

    if (usedWords.has(word)) {
      return `"${word}" 은(는) 이미 사용된 단어입니다!`;
    }

    if (lastWord !== '') {
      const lastChar = lastWord[lastWord.length - 1];
      const dueumChar = DUEUM_MAP[lastChar] || lastChar;
      const firstChar = word[0];

      if (firstChar !== lastChar && firstChar !== dueumChar) {
        if (lastChar !== dueumChar) {
          return `"${lastChar}" 또는 "${dueumChar}"(으)로 시작해야 합니다!`;
        } else {
          return `"${lastChar}"(으)로 시작해야 합니다!`;
        }
      }
    }

    return null;
  }

  async function _checkDictionaryWord(word) {
    // 🌟 끄투코리아 429,580개 단어 데이터베이스에서 0ms 즉시 검색
    if (typeof KkutuDict !== 'undefined') {
      if (!KkutuDict.isReady()) {
        await KkutuDict.ensureLoaded();
      }
      return KkutuDict.has(word);
    }
    return true;
  }

  function _addWord(word, playerName, isLocal, forcedNextIdx, actorId) {
    isTurnTransitioning = false;
    usedWords.add(word);
    lastWord = word;
    const curPlayer = _getCurrentPlayer();
    const scorerId = actorId || (curPlayer ? curPlayer.id : (_context.myId || 'me'));
    words.push({ word, playerName, playerId: scorerId });

    // 🌟 글자 수 기반 점수 계산 (글자수 × 1.5점)
    if (isLocal) {
      const wordScore = Math.floor(word.length * 1.5);
      playerScores[scorerId] = (playerScores[scorerId] || 0) + wordScore;
    }

    _renderChain();
    _updateStageDisplay();

    const nextIdx = (forcedNextIdx !== undefined && forcedNextIdx !== null)
      ? forcedNextIdx
      : (currentTurnIndex + 1) % playersList.length;
    currentTurnIndex = nextIdx;

    if (isLocal && !_isDevMode()) {
      P2P.send({
        type: 'wc_word',
        word: word,
        nextTurnIndex: nextIdx,
        totalTimeLeft: totalTimeLeft,
        whoName: playerName,
        scoreGain: Math.floor(word.length * 1.5),
        scorerId: scorerId
      });
    }

    _updateTurnUI();
    _updateSidebarWins();
    _startTurnTimer();
  }

  function _renderChain() {
    const chain = document.getElementById('wc-chain');
    if (!chain) return;
    chain.innerHTML = '';
    const myName = _context.myNickname || '나';
    const myId = String(_context.myId || 'me');

    for (let idx = words.length - 1; idx >= 0; idx--) {
      const { word, playerName, playerId } = words[idx];
      const isStart = playerName === '시작 단어';
      const isMe = playerId ? (String(playerId) === myId) : (playerName === myName);
      const isLatest = (idx === words.length - 1 && idx > 0);

      const chip = document.createElement('div');
      chip.className = 'wc-history-chip ' + (isStart ? 'start-chip' : (isMe ? 'me-chip' : 'opp-chip')) + (isLatest ? ' is-latest' : '');
      chip.innerHTML = `
        <span class="wc-chip-num">#${idx + 1}</span>
        <span class="wc-chip-author">${_escapeHtml(playerName)}</span>
        <strong class="wc-chip-word">${_escapeHtml(word)}</strong>
        ${isLatest ? '<span class="wc-chip-badge">최신</span>' : ''}
      `;
      chain.appendChild(chip);
    }
    chain.scrollLeft = 0;
  }

  function _updateStageDisplay() {
    const focusCharEl = document.getElementById('wc-focus-char');
    const subLabel    = document.getElementById('wc-stage-sub-label');

    if (!lastWord) return;
    const lastChar = lastWord[lastWord.length - 1];
    const dueum = DUEUM_MAP[lastChar];
    const hasDueum = Boolean(dueum && dueum !== lastChar);

    if (subLabel) subLabel.textContent = '이어받을 글자';
    if (focusCharEl) {
      focusCharEl.textContent = hasDueum ? `${lastChar}(${dueum})` : lastChar;
      focusCharEl.className = 'wc-focus-char' + (hasDueum ? ' has-dueum' : '');
    }
  }

  function _updateTurnUI() {
    const label    = document.getElementById('wc-turn-label');
    const text     = document.getElementById('wc-turn-text');
    const inputBar = document.getElementById('wc-bottom-input-bar');
    const input    = document.getElementById('wc-input');
    const submit   = document.getElementById('wc-submit');
    const curPlayer = _getCurrentPlayer();
    const canAct = _isMyTurn();
    const isActualMe = _isActualMyTurn();
    const isDevBotTurn = _isDevMode() && !isActualMe;

    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(currentTurnIndex);
    }

    if (label) label.className = 'turn-label ' + (canAct ? 'my-turn' : 'opp-turn');
    if (text) {
      text.textContent = isActualMe
        ? '내 턴'
        : (isDevBotTurn ? `[대리] ${curPlayer ? curPlayer.name : '봇'} 턴` : `${curPlayer ? curPlayer.name : '상대'} 턴`);
    }

    if (inputBar) {
      inputBar.classList.toggle('hidden', gameOver);
      inputBar.classList.toggle('is-chat-mode', !canAct && !gameOver);
    }

    if (input) {
      input.disabled = gameOver;
      input.placeholder = isDevBotTurn
        ? `[${curPlayer ? curPlayer.name : '봇'}] 단어를 입력하세요...`
        : (canAct ? '단어를 입력하세요...' : '채팅 입력 또는 다음 단어 미리 입력...');
      if (gameOver) {
        input.value = '';
      } else if (canAct) {
        // 미리 입력해 둔 텍스트를 유지한 채 포커스만 이동
        _setGameTimeout(() => input.focus(), 60);
      }
    }
    if (submit) submit.disabled = gameOver || (canAct && (isValidating || isTurnTransitioning));
  }

  /* ── 실시간 턴 타이머 ── */
  function _startTurnTimer() {
    _stopTimer();
    currentTurnLimit = _calcTurnLimit();
    turnTimeLeft = currentTurnLimit;
    lastTickTime = Date.now();

    _updateTimerBar();

    timerInterval = setInterval(() => {
      if (gameOver) {
        _stopTimer();
        return;
      }

      const now = Date.now();
      const dt = (now - lastTickTime) / 1000;
      lastTickTime = now;

      totalTimeLeft = Math.max(0, totalTimeLeft - dt);
      turnTimeLeft = Math.max(0, turnTimeLeft - dt);

      _updateTimerBar();

      if (typeof Sound !== 'undefined') {
        const timeRatio = Math.max(0, totalTimeLeft / TOTAL_GAME_TIME);
        Sound.setBgmSpeed(timeRatio);
      }

      if (turnTimeLeft <= 0 || totalTimeLeft <= 0) {
        _stopTimer();
        if (!gameOver) {
          const curPlayer = playersList[currentTurnIndex];
          const loserName = curPlayer ? curPlayer.name : (_context.myNickname || '플레이어');
          const loserId   = curPlayer ? curPlayer.id : (_context.myId || '');

          if (_isMyTurn()) {
            const myId = _context.myId || 'me';
            const iLost = String(loserId) === String(myId);
            if (!_isDevMode()) P2P.send({ type: 'wc_timeout', loserName: loserName, loserId: loserId });
            _handleRoundEnd(!iLost, null, loserName, loserId);
          }
        }
      }
    }, 50);
  }

  function _stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function _updateTimerBar() {
    const tb = document.getElementById('wc-turn-bar');
    if (!tb) return;

    const ratio = Math.max(0, Math.min(1, turnTimeLeft / currentTurnLimit));
    tb.style.width = (ratio * 100) + '%';

    if (ratio <= 0.25) {
      tb.className = 'timer-bar critical';
    } else if (ratio <= 0.5) {
      tb.className = 'timer-bar warning';
    } else {
      tb.className = 'timer-bar';
    }
  }

  function _showStageNotice(msg, isValidating = false) {
    const board = document.getElementById('wc-notice-board');
    if (!board) return;
    board.innerHTML = msg;
    board.className = 'wc-notice-board show' + (isValidating ? ' validating' : ' error shake');
    setTimeout(() => board && board.classList.remove('shake'), 400);
  }

  function _clearStageNotice() {
    const board = document.getElementById('wc-notice-board');
    if (board) {
      board.textContent = '';
      board.className = 'wc-notice-board';
    }
  }

  /* ── P2P 메시지 수신 ── */
  function _onMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;

    if (_isHost() && !_isDevMode() && senderId && senderId !== 'host') {
      if (['wc_word', 'wc_invalid_attempt', 'wc_timeout'].includes(data.type)) {
        const curPlayer = playersList[currentTurnIndex];
        if (!curPlayer || String(curPlayer.id) !== String(senderId)) {
          return; // 현재 턴 플레이어가 아닌 발신자의 제출/시간초과 스푸핑 차단
        }
        if (data.type === 'wc_word') {
          const safeWord = String(data.word || '').trim().slice(0, 32);
          data = {
            ...data,
            word: safeWord,
            whoName: curPlayer.name,
            scorerId: curPlayer.id,
            scoreGain: Math.floor(safeWord.length * 1.5)
          };
        } else if (data.type === 'wc_invalid_attempt') {
          data = { ...data, playerName: curPlayer.name };
        } else if (data.type === 'wc_timeout') {
          data = { ...data, loserId: curPlayer.id, loserName: curPlayer.name };
        }
        P2P.send(data, null, senderId);
      }
    }

    if (data.type === 'WC_SYNC_STATE') {
      if (Array.isArray(data.words)) words = data.words;
      if (data.lastWord) lastWord = data.lastWord;
      if (typeof data.currentTurnIndex === 'number') currentTurnIndex = data.currentTurnIndex;
      if (typeof data.totalTimeLeft === 'number') totalTimeLeft = data.totalTimeLeft;
      if (typeof data.gameOver === 'boolean') gameOver = data.gameOver;
      _renderChain();
      _updateStageDisplay();
      _updateTurnUI();
    } else if (data.type === 'wc_word') {
      // 🌟 상대방이 단어 제출 시 내 로컬 타이머도 즉시 일시정지
      _stopTimer();

      // 🌟 상대방 점수 반영
      if (data.scorerId && typeof data.scoreGain === 'number') {
        playerScores[data.scorerId] = (playerScores[data.scorerId] || 0) + data.scoreGain;
      }

      if (typeof data.totalTimeLeft === 'number') totalTimeLeft = data.totalTimeLeft;
      const focusEl  = document.getElementById('wc-focus-char');
      const subLabel = document.getElementById('wc-stage-sub-label');
      if (focusEl)  { focusEl.textContent = data.word; focusEl.className = 'wc-focus-char bounce-pop'; }
      if (subLabel) subLabel.textContent = `[${data.whoName || '상대방'}] 제출 완료!`;
      if (typeof Sound !== 'undefined') {
      if (typeof Sound.play === 'function') {
        Sound.play(word.length >= 4 ? 'word.long' : 'word.ok');
      } else {
        Sound.playWordSubmit();
      }
    }
      _setGameTimeout(() => {
        if (gameOver) return;
        _addWord(data.word, data.whoName || '상대방', false, data.nextTurnIndex, data.scorerId);
      }, 1000);

    } else if (data.type === 'wc_invalid_attempt') {
      _triggerWordError(data.word, data.playerName || '상대방', false, data.error);

    } else if (data.type === 'wc_timeout') {
      const myId    = _context.myId || '';
      const loserId = data.loserId  || '';
      let iLost;
      if (loserId) {
        iLost = (String(loserId) === String(myId));
      } else {
        iLost = (data.loserName === (_context.myNickname || '나'));
      }
      _stopTimer();
      _handleRoundEnd(!iLost, iLost ? null : myId, data.loserName || '상대방', loserId);

    } else if (data.type === 'wc_round_result') {
      // 호스트가 보내는 라운드 결과 -> 게스트도 새 라운드 시작!
      if (data.roundWins) Object.assign(roundWins, data.roundWins);
      if (data.playerScores) Object.assign(playerScores, data.playerScores);
      _updateSidebarWins();
      _setGameTimeout(() => {
        if (gameOver) return;
        _startNextRound(data.nextRound, data.startWord);
      }, 2500);

    } else if (data.type === 'wc_snapshot') {
      words = data.words || words;
      usedWords = new Set(data.usedWords || []);
      currentTurnIndex = (typeof data.currentTurnIndex === 'number') ? data.currentTurnIndex : currentTurnIndex;
      lastWord = data.lastWord || lastWord;
      if (typeof data.maxRounds === 'number' && data.maxRounds >= 1) {
        MAX_ROUNDS = Math.max(1, Math.min(20, data.maxRounds));
      }
      currentRound = data.currentRound || currentRound;
      if (data.roundWins) Object.assign(roundWins, data.roundWins);
      totalTimeLeft = (typeof data.totalTimeLeft === 'number') ? data.totalTimeLeft : totalTimeLeft;
      gameOver = !!data.gameOver;
      _renderChain();
      _updateStageDisplay();
      _updateTurnUI();
      _updateRoundBadge();
      _updateSidebarWins();
      if (!gameOver) _startTurnTimer();
    } else if (data.type === 'wc_turn_sync') {
      if (gameOver) return;
      if (data.removedPlayerId) {
        const ridx = playersList.findIndex(p => String(p.id) === String(data.removedPlayerId));
        if (ridx !== -1) playersList.splice(ridx, 1);
      }
      if (playersList.length > 0 && typeof data.currentTurnIndex === 'number') {
        currentTurnIndex = Math.max(0, Math.min(playersList.length - 1, data.currentTurnIndex));
      }
      if (typeof data.totalTimeLeft === 'number' && Number.isFinite(data.totalTimeLeft)) {
        totalTimeLeft = data.totalTimeLeft;
      }
      isValidating = false;
      isTurnTransitioning = false;
      _updateTurnUI();
      _updateSidebarWins();
      if (data.restartTimer) _startTurnTimer();
    } else if (data.type === 'wc_final') {
      // 게임 최종 결과
      if (data.roundWins) Object.assign(roundWins, data.roundWins);
      if (data.playerScores) Object.assign(playerScores, data.playerScores);
      if (!gameOver) {
        gameOver = true;
        const myId = _context.myId || '';
        const iWon = (String(data.winnerId) === String(myId));
        _stopTimer();
        _updateSidebarWins();
        _showStageNotice(iWon ? '<i class="fa-solid fa-trophy"></i> 최종 승리!' : `<i class="fa-solid fa-trophy"></i> ${_escapeHtml(data.winnerName)}님 최종 우승!`, false);
        const inputBar = document.getElementById('wc-bottom-input-bar');
        const input    = document.getElementById('wc-input');
        const submit   = document.getElementById('wc-submit');
        if (inputBar) inputBar.classList.add('hidden');
        if (input)  input.disabled  = true;
        if (submit) submit.disabled = true;
        const leaderboard = playersList.map(p => ({
          id: p.id,
          name: p.name,
          score: playerScores[p.id] || 0
        })).sort((a, b) => b.score - a.score);
        _setGameTimeout(() => {
          _onResult && _onResult(iWon, `${data.winnerName || '우승자'}님 최종 우승!`, leaderboard);
        }, 1500);
      }
    }
  }

  /* ── 라운드 종료 처리 ── */
  function _handleRoundEnd(iWon, winnerId, loserName, loserIdParam) {
    if (isRoundEnding || gameOver) return;
    _stopTimer();
    isRoundEnding = true;
    isTurnTransitioning = false;
    const myId     = _context.myId || '';
    const myName   = _context.myNickname || '나';

    // 🌟 탈락자 식별 및 점수 20% 차감 패널티
    const loserIdActual = loserIdParam
      || (loserName ? (playersList.find(p => p.name === loserName)?.id || '') : '')
      || (iWon ? '' : myId);

    if (loserIdActual && playerScores[loserIdActual] !== undefined) {
      playerScores[loserIdActual] = Math.max(0, Math.floor(playerScores[loserIdActual] * 0.8));
    }

    // 생존자 전원에게 라운드 승리 1회 부여
    playersList.forEach(p => {
      if (!loserIdActual || String(p.id) !== String(loserIdActual)) {
        roundWins[p.id] = (roundWins[p.id] || 0) + 1;
      }
    });

    const safeLoserName = _escapeHtml(loserName || (iWon ? '상대방' : myName));
    _updateSidebarWins();
    _showStageNotice(
      _isDevMode()
        ? `<i class="fa-solid fa-hourglass-end"></i> ${safeLoserName}님 시간 초과 (라운드 ${currentRound})`
        : (iWon ? `<i class="fa-solid fa-award"></i> 라운드 ${currentRound} 승리!` : `<i class="fa-solid fa-hourglass-end"></i> ${safeLoserName}님 시간 초과 (라운드 ${currentRound})`),
      false
    );

    const inputBar = document.getElementById('wc-bottom-input-bar');
    const input    = document.getElementById('wc-input');
    const submit   = document.getElementById('wc-submit');
    if (inputBar) {
      inputBar.classList.remove('hidden');
      inputBar.classList.add('is-chat-mode');
    }
    if (input)  {
      input.disabled = false;
      input.placeholder = '채팅 입력...';
    }
    if (submit) submit.disabled = false;

    // 호스트가 다음 라운드 또는 최종 결과 발행
    if (_isHost()) {
      const snap = JSON.parse(JSON.stringify(roundWins));
      const scoreSnap = JSON.parse(JSON.stringify(playerScores));
      if (currentRound < MAX_ROUNDS) {
        const nextRound = currentRound + 1;
        const nextStartWord = START_WORDS[Math.floor(Math.random() * START_WORDS.length)];
        if (!_isDevMode()) {
          P2P.send({
            type: 'wc_round_result',
            roundWins: snap,
            playerScores: scoreSnap,
            nextRound: nextRound,
            startWord: nextStartWord
          });
        }
        _setGameTimeout(() => {
          if (gameOver) return;
          _startNextRound(nextRound, nextStartWord);
        }, 2500);
      } else {
        // 🌟 최종 승자: 점수 기반 (동점이면 라운드 승리 수로 타이브레이크)
        let maxScore = -1, finalWinnerId = null, finalWinnerName = '';
        playersList.forEach(p => {
          const s = playerScores[p.id] || 0;
          const w = roundWins[p.id] || 0;
          if (s > maxScore || (s === maxScore && w > (roundWins[finalWinnerId] || 0))) {
            maxScore = s;
            finalWinnerId = p.id;
            finalWinnerName = p.name;
          }
        });
        if (!_isDevMode()) {
          P2P.send({ type:'wc_final', winnerId:finalWinnerId, winnerName:finalWinnerName, roundWins:snap, playerScores:scoreSnap });
        }
        gameOver = true;
        const leaderboard = playersList.map(p => ({
          id: p.id,
          name: p.name,
          score: playerScores[p.id] || 0
        })).sort((a, b) => b.score - a.score);
        _setGameTimeout(() => {
          const myWon = (String(finalWinnerId) === String(myId));
          _onResult && _onResult(myWon, `${finalWinnerName}님 최종 우승!`, leaderboard);
        }, 2000);
      }
    }
  }

  /* 🌟 다음 라운드 시작 (모든 플레이어 단어 목록 및 알림판 깨끗이 초기화) 🌟 */
  function _startNextRound(nextRound, startWord) {
    currentRound = nextRound || (currentRound + 1);
    words         = [];
    usedWords     = new Set();
    currentTurnIndex = 0;
    totalTimeLeft    = TOTAL_GAME_TIME;
    isValidating     = false;
    isTurnTransitioning = false;
    isRoundEnding    = false;

    const initialWord = startWord || START_WORDS[Math.floor(Math.random() * START_WORDS.length)];
    usedWords.add(initialWord);
    lastWord = initialWord;
    words.push({ word: initialWord, playerName: '시작 단어', playerId: '' });

    // 🌟 화면 초기화
    _renderChain();
    _updateStageDisplay();
    _updateTurnUI();
    _updateRoundBadge();
    _clearStageNotice(); // 🌟 이전 라운드 알림판 완벽 제거!

    if (typeof Sound !== 'undefined') Sound.startBgm('wordchain');
    _startTurnTimer();
  }

  function _updateRoundBadge() {
    const badge = document.getElementById('wc-round-badge');
    if (badge) badge.innerHTML = `<i class="fa-solid fa-flag"></i> Round ${currentRound} / ${MAX_ROUNDS}`;
  }

  function _updateSidebarWins() {
    // 프로필 카드 점수 배지 표시 제거
    playersList.forEach((p, idx) => {
      const item = document.getElementById(`gsp-item-${idx}`);
      if (!item) return;
      const badge = item.querySelector('.gsp-win-count-badge');
      if (badge) badge.remove();
    });
  }

  function destroy() {
    _stopTimer();
    _clearAllPendingTimers();
    isTurnTransitioning = false;
    if (typeof Sound !== 'undefined') Sound.startBgm('lobby');
    P2P.offMessage(_onMessage);
  }

  function rematch() {
    const c = document.getElementById('game-content');
    if (c) init(c, _onResult, _context);
  }

  function _escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  /* ── 인게임 플레이어 탈주 처리 ── */
  function removePlayer(playerId) {
    if (gameOver) return;
    const idx = playersList.findIndex(p => String(p.id) === String(playerId));
    if (idx === -1) return;

    const wasCurrentTurn = (idx === currentTurnIndex);
    playersList.splice(idx, 1);
    if (playersList.length === 0) return;

    // 턴 인덱스 재조정
    if (idx < currentTurnIndex) {
      currentTurnIndex = Math.max(0, currentTurnIndex - 1);
    } else if (currentTurnIndex >= playersList.length) {
      currentTurnIndex = 0;
    }

    // 남은 플레이어가 1명이면 자동 승리
    if (playersList.length === 1) {
      _stopTimer();
      gameOver = true;
      const winner = playersList[0];
      const myId = _context.myId || '';
      const isSpectator = !(_context && _context.isDevMode) && !!(_context && _context.isSpectator);
      const iWon = !isSpectator && ((String(winner.id) === String(myId)) || (winner.isHost && _isHost()));
      const reason = iWon ? '상대방이 나가서 승리했어요!' : `${winner.name}님 자동 승리!`;
      _showStageNotice(iWon ? '<i class="fa-solid fa-trophy"></i> 상대방이 나가서 승리!' : `<i class="fa-solid fa-trophy"></i> ${_escapeHtml(winner.name)}님 자동 승리!`, false);
      _setGameTimeout(() => { _onResult && _onResult(iWon, reason); }, 700);
      return;
    }

    // 3인 이상: 차례인 사람이 나간 경우 다음 차례로 자연스럽게 넘기고 타이머 재시작
    if (wasCurrentTurn) {
      isValidating = false;
      isTurnTransitioning = false;
      _updateTurnUI();
      _updateSidebarWins();
      _startTurnTimer();
      if (_isHost() && !_isDevMode()) {
        P2P.send({
          type: 'wc_turn_sync',
          removedPlayerId: playerId,
          currentTurnIndex,
          totalTimeLeft,
          restartTimer: true
        });
      }
      return;
    }

    _updateTurnUI();
    _updateSidebarWins();
  }

  function sendSnapshotTo(targetPeerId) {
    if (!_isHost()) return;
    P2P.send({
      type: 'wc_snapshot',
      words: words,
      usedWords: Array.from(usedWords),
      currentTurnIndex: currentTurnIndex,
      lastWord: lastWord,
      currentRound: currentRound,
      maxRounds: MAX_ROUNDS,
      roundWins: roundWins,
      totalTimeLeft: totalTimeLeft,
      gameOver: gameOver
    }, targetPeerId);
  }

  return { init, destroy, rematch, sendSnapshotTo, removePlayer };
})();
