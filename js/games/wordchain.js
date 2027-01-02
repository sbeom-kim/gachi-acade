/**
 * wordchain.js — 끝말잇기 (배치 W: 왼쪽 사람 줄 + 화면 가득 큰 글자 + 하단 입력)
 * - 사전(5.6MB)을 받는 동안에는 타이머를 시작하지 않고, 실패 시 다시 받기 버튼 제공
 * P2P: { type:'wc_word', word, nextTurnIndex, totalTimeLeft, whoName, scoreGain, scorerId }
 *      { type:'wc_invalid_attempt', word, error, playerName }
 *      { type:'wc_timeout', loserName, loserId }
 *      { type:'wc_round_result', roundWins, playerScores, nextRound, startWord }
 *      { type:'wc_turn_sync', removedPlayerId, currentTurnIndex, totalTimeLeft, restartTimer }
 *      { type:'wc_final', winnerId, winnerName, roundWins, playerScores }
 */
const WordchainGame = (() => {
  'use strict';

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

  const TOTAL_GAME_TIME = 150.0;
  let MAX_ROUNDS = 3;
  const START_WORDS = ['하늘', '바다', '산', '강', '꽃', '나무', '구름', '별', '달', '해', '사과', '나비', '가방', '우주', '사랑'];

  let containerEl = null;
  let rootEl = null;
  let _initSeq = 0;

  let words = [];
  let lastWord = '';
  let lastSubmitterId = '';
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
  let _dictState = 'ready'; // 'loading' | 'ready' | 'error'
  let _promptOverride = null; // { title, sub }

  let currentRound = 1;
  let roundWins = {};
  let playerScores = {};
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

  function _escapeHtml(str) {
    if (window.GachiStage) return window.GachiStage.escapeHtml(str);
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function init(container, onResult, context) {
    _stopTimer();
    _clearAllPendingTimers();

    const mySeq = ++_initSeq;
    containerEl = container;
    _onResult = onResult;
    _context = context || {};
    MAX_ROUNDS = (_context && typeof _context.targetRounds === 'number')
      ? Math.max(1, Math.min(20, _context.targetRounds))
      : 3;

    currentRound = 1;
    words = [];
    lastWord = '';
    lastSubmitterId = '';
    usedWords = new Set();
    gameOver = false;
    currentTurnIndex = 0;
    isValidating = false;
    isTurnTransitioning = false;
    isRoundEnding = false;
    totalTimeLeft = TOTAL_GAME_TIME;
    _promptOverride = null;

    playersList = (_context.players && _context.players.length > 0)
      ? [..._context.players]
      : [{ id: 'host', name: '호스트', isHost: true }];

    roundWins = {};
    playerScores = {};
    playersList.forEach(p => {
      roundWins[p.id] = 0;
      playerScores[p.id] = 0;
    });

    const initialWord = _context.startWord || '하늘';
    usedWords.add(initialWord);
    lastWord = initialWord;
    words.push({ word: initialWord, playerName: '시작 단어', playerId: '' });

    container.innerHTML = `
      <div class="g W wordchain" id="wordchain-stage">
        <div class="in">
          <header class="hd">
            <h1>끝말잇기<span id="wc-round-badge">${currentRound}라운드 / ${MAX_ROUNDS}</span></h1>
            ${_isDevMode() ? '<button type="button" id="wc-dev-timeout-btn">시간초과</button>' : ''}
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>
          <div class="op" id="wc-players-list"></div>
          <main class="md">
            <div class="ch">
              <div class="wc-focus-wrap">
                <span class="wc-focus-label" id="wc-focus-label">이어갈 글자</span>
                <div class="big1" id="wc-focus-char"></div>
              </div>
              <div class="wc-cards-shell" aria-label="지금까지 나온 단어 목록">
                <div class="wc-cards-viewport" id="wc-cards-viewport">
                  <div class="wc-cards-track" id="wc-chain"></div>
                </div>
              </div>
            </div>
          </main>
          <footer class="ac">
            <div class="tm"><i id="wc-turn-bar" style="width:100%"></i></div>
            <div class="tt">
              <h2 id="wc-prompt-title">준비하고 있어요</h2>
              <p id="wc-prompt-sub">잠시만 기다려 주세요.</p>
            </div>
            <div class="bt" id="wc-bottom-input-bar">
              <input class="fi" id="wc-input" aria-label="단어" placeholder="단어를 입력하세요" autocomplete="off" spellcheck="false" />
              <button type="button" class="go" id="wc-submit">내기</button>
            </div>
          </footer>
        </div>
      </div>
    `;

    rootEl = container.querySelector('#wordchain-stage');

    if (window.GachiStage && rootEl) {
      window.GachiStage.bindHeaderActions(rootEl, {
        onRules: () => {
          window.GachiStage.openRulesModal(rootEl, {
            id: 'wordchain-rules-modal',
            title: '끝말잇기 규칙',
            sections: [
              { heading: '단어 잇기', lines: ['화면에 크게 보이는 글자로 시작하는 2글자 이상 한국어 단어를 입력합니다.', '두음법칙(예: 리→이, 녀→여)도 인정됩니다.'] },
              { heading: '중복 금지', lines: ['같은 라운드에서 이미 나온 단어는 다시 쓸 수 없습니다.'] },
              { heading: '승패', lines: ['제한 시간 안에 내지 못하면 라운드가 끝나고, 생존자에게 1승이 주어집니다.'] }
            ]
          });
        }
      });
    }

    const input = rootEl.querySelector('#wc-input');
    const submit = rootEl.querySelector('#wc-submit');
    const devTimeoutBtn = rootEl.querySelector('#wc-dev-timeout-btn');

    if (submit) submit.addEventListener('click', _handleSubmit);
    if (input) {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) _handleSubmit();
      });
    }
    if (devTimeoutBtn) {
      devTimeoutBtn.addEventListener('click', () => {
        if (gameOver || isRoundEnding || _dictState !== 'ready') return;
        turnTimeLeft = 0;
      });
    }

    if (typeof Sound !== 'undefined') {
      Sound.startBgm('wordchain');
    }

    P2P.offMessage(_onMessage);
    P2P.onMessage(_onMessage);

    _ensureDictionaryAndStart(mySeq);
  }

  async function _ensureDictionaryAndStart(seq) {
    if (typeof KkutuDict === 'undefined' || KkutuDict.isReady()) {
      _dictState = 'ready';
      _renderAll();
      _startTurnTimer();
      return;
    }

    _dictState = 'loading';
    _renderAll();
    const ok = await KkutuDict.ensureLoaded();
    if (seq !== _initSeq || gameOver) return;

    if (ok && KkutuDict.isReady()) {
      _dictState = 'ready';
      _renderAll();
      _startTurnTimer();
    } else {
      _dictState = 'error';
      _renderAll();
    }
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

  function _calcTurnLimit() {
    const ratio = Math.max(0.15, totalTimeLeft / TOTAL_GAME_TIME);
    return Math.max(4.0, 20.0 * ratio);
  }

  function _renderAll() {
    _renderPlayers();
    _renderChain();
    _updateStageDisplay();
    _updateRoundBadge();
    _updateTurnUI();
  }

  function _renderPlayers() {
    const listEl = rootEl && rootEl.querySelector('#wc-players-list');
    if (!listEl || !window.GachiStage) return;

    const myId = String((_context && _context.myId) || '');
    const nextIdx = playersList.length > 0 ? ((currentTurnIndex + 1) % playersList.length) : -1;

    listEl.innerHTML = playersList.map((p, idx) => {
      const isTurn = !gameOver && idx === currentTurnIndex;
      const isMe = myId && String(p.id) === myId;
      let sub = '대기 중';
      if (isTurn) {
        sub = isMe ? '내 차례' : '생각 중';
      } else if (lastSubmitterId && String(p.id) === String(lastSubmitterId)) {
        sub = '방금 냈어요';
      } else if (idx === nextIdx && playersList.length > 1) {
        sub = '다음';
      }
      const wins = roundWins[p.id] || 0;
      return window.GachiStage.renderPlayerStrip({
        player: p,
        nameOverride: p.name || `플레이어${idx + 1}`,
        subText: sub,
        bigHtml: `${wins}<small>승</small>`,
        isTurn
      });
    }).join('');
  }

  async function _handleSubmit() {
    if (_dictState === 'error') {
      _ensureDictionaryAndStart(_initSeq);
      return;
    }
    if (_dictState !== 'ready' || gameOver || isValidating || isTurnTransitioning) return;

    const input = document.getElementById('wc-input');
    const submit = document.getElementById('wc-submit');
    if (!input) return;
    const rawVal = input.value.trim();
    if (!rawVal) return;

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

  function _triggerWordSuccess(word, playerName, isLocal, actorId) {
    _stopTimer();
    isTurnTransitioning = true;
    const submit = document.getElementById('wc-submit');
    if (submit) submit.disabled = true;

    const focusEl = document.getElementById('wc-focus-char');
    const focusLbl = document.getElementById('wc-focus-label');
    if (focusEl) {
      focusEl.textContent = word;
      focusEl.className = 'big1 is-word';
    }
    if (focusLbl) {
      focusLbl.textContent = `${playerName}님이 낸 단어`;
    }
    _promptOverride = {
      title: `${playerName}님이 냈어요`,
      sub: `"${word}" 다음 차례로 넘어가요.`
    };
    _updateTurnUI();

    if (typeof Sound !== 'undefined') {
      if (typeof Sound.play === 'function') {
        Sound.play(word.length >= 4 ? 'word.long' : 'word.ok');
      } else {
        Sound.playWordSubmit();
      }
    }

    _setGameTimeout(() => {
      if (gameOver) return;
      _promptOverride = null;
      _addWord(word, playerName, isLocal, null, actorId);
    }, 1000);
  }

  function _triggerWordError(word, playerName, isLocal, customErrorMsg) {
    const input = document.getElementById('wc-input');
    if (isLocal && input) input.value = '';

    const reason = customErrorMsg || '사전에 없는 말이에요.';
    _promptOverride = {
      title: `"${word}" 쓸 수 없어요`,
      sub: `${playerName}: ${reason}`
    };
    _updateTurnUI();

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
        word,
        playerName,
        error: reason
      });
    }

    _setGameTimeout(() => {
      if (gameOver) return;
      _promptOverride = null;
      _updateStageDisplay();
      _updateTurnUI();
      const submit = document.getElementById('wc-submit');
      const curInput = document.getElementById('wc-input');
      if (_isMyTurn()) {
        if (submit) submit.disabled = false;
        if (curInput) curInput.focus();
      }
    }, 900);
  }

  function _validateBasicWord(word) {
    if (word.length < 2) return '두 글자 이상이어야 해요.';
    if (!/^[\uAC00-\uD7A3]+$/.test(word)) return '한글 단어만 쓸 수 있어요.';
    if (usedWords.has(word)) return '이미 나온 말은 못 써요.';
    if (lastWord !== '') {
      const lastChar = lastWord[lastWord.length - 1];
      const dueumChar = DUEUM_MAP[lastChar] || lastChar;
      const firstChar = word[0];
      if (firstChar !== lastChar && firstChar !== dueumChar) {
        return lastChar !== dueumChar
          ? `"${lastChar}" 또는 "${dueumChar}"(으)로 시작해야 해요.`
          : `"${lastChar}"(으)로 시작해야 해요.`;
      }
    }
    return null;
  }

  async function _checkDictionaryWord(word) {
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
    lastSubmitterId = scorerId;
    words.push({ word, playerName, playerId: scorerId });

    if (isLocal) {
      const wordScore = Math.floor(word.length * 1.5);
      playerScores[scorerId] = (playerScores[scorerId] || 0) + wordScore;
    }

    const nextIdx = (forcedNextIdx !== undefined && forcedNextIdx !== null)
      ? forcedNextIdx
      : (currentTurnIndex + 1) % playersList.length;
    currentTurnIndex = nextIdx;

    if (isLocal && !_isDevMode()) {
      P2P.send({
        type: 'wc_word',
        word,
        nextTurnIndex: nextIdx,
        totalTimeLeft,
        whoName: playerName,
        scoreGain: Math.floor(word.length * 1.5),
        scorerId
      });
    }

    _renderAll();
    _startTurnTimer();
  }

  function _renderChain() {
    const chain = document.getElementById('wc-chain');
    if (!chain) return;
    if (!words.length) {
      chain.innerHTML = '';
      return;
    }
    const lastIdx = words.length - 1;
    chain.innerHTML = words.map((entry, idx) => {
      const isLatest = idx === lastIdx;
      const wStr = String(entry.word || '');
      const who = entry.playerName ? _escapeHtml(entry.playerName) : `#${idx + 1}`;
      let wordHtml = _escapeHtml(wStr);
      if (isLatest && wStr.length >= 2) {
        const head = _escapeHtml(wStr.slice(0, -1));
        const tail = _escapeHtml(wStr.slice(-1));
        wordHtml = `${head}<em class="wc-last-ch">${tail}</em>`;
      }
      const cls = `wc-word-card${isLatest ? ' is-latest' : ''}${isLatest && words.length > 1 ? ' is-entering' : ''}`;
      const sep = idx > 0 ? '<span class="wc-card-sep" aria-hidden="true">→</span>' : '';
      return `${sep}<div class="${cls}"><span class="wc-word-meta">${who}</span><strong class="wc-word-text">${wordHtml}</strong></div>`;
    }).join('');

    const vp = document.getElementById('wc-cards-viewport');
    if (vp) {
      requestAnimationFrame(() => {
        vp.scrollTo({ left: vp.scrollWidth, behavior: words.length > 1 ? 'smooth' : 'auto' });
      });
    }
  }

  function _updateStageDisplay() {
    const focusCharEl = document.getElementById('wc-focus-char');
    const focusLbl = document.getElementById('wc-focus-label');
    if (!focusCharEl || !lastWord) return;
    const lastChar = lastWord[lastWord.length - 1];
    const dueum = DUEUM_MAP[lastChar];
    const hasDueum = Boolean(dueum && dueum !== lastChar);
    focusCharEl.textContent = hasDueum ? `${lastChar}(${dueum})` : lastChar;
    focusCharEl.className = hasDueum ? 'big1 is-dueum' : 'big1';
    if (focusLbl) focusLbl.textContent = '이어갈 글자';
  }

  function _updateTurnUI() {
    const titleEl = document.getElementById('wc-prompt-title');
    const subEl = document.getElementById('wc-prompt-sub');
    const inputBar = document.getElementById('wc-bottom-input-bar');
    const input = document.getElementById('wc-input');
    const submit = document.getElementById('wc-submit');

    const curPlayer = _getCurrentPlayer();
    const canAct = _dictState === 'ready' && _isMyTurn();
    const isActualMe = _isActualMyTurn();
    const isDevBotTurn = _isDevMode() && !isActualMe;

    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(currentTurnIndex);
    }

    if (_dictState === 'loading') {
      if (titleEl) titleEl.textContent = '사전을 불러오고 있어요';
      if (subEl) subEl.textContent = '준비가 끝나면 바로 시작해요.';
      if (input) { input.disabled = true; input.placeholder = '사전 준비 중...'; }
      if (submit) { submit.disabled = true; submit.textContent = '준비 중'; }
      return;
    }

    if (_dictState === 'error') {
      if (titleEl) titleEl.textContent = '사전을 불러오지 못했어요';
      if (subEl) subEl.textContent = '네트워크를 확인한 뒤 다시 받아 주세요.';
      if (input) { input.disabled = true; input.placeholder = '사전 불러오기 실패'; }
      if (submit) { submit.disabled = false; submit.textContent = '다시 받기'; }
      return;
    }

    const lastChar = lastWord ? lastWord[lastWord.length - 1] : '';
    const dueum = DUEUM_MAP[lastChar];
    const startLabel = (dueum && dueum !== lastChar) ? `${lastChar}(${dueum})` : lastChar;

    if (_promptOverride) {
      if (titleEl) titleEl.textContent = _promptOverride.title;
      if (subEl) subEl.textContent = _promptOverride.sub;
    } else if (gameOver) {
      if (titleEl) titleEl.textContent = '경기가 끝났어요';
      if (subEl) subEl.textContent = '결과를 확인해 주세요.';
    } else if (canAct) {
      if (titleEl) titleEl.textContent = `${startLabel}로 시작하는 말`;
      if (subEl) subEl.textContent = isDevBotTurn
        ? `${curPlayer ? curPlayer.name : '봇'} 차례를 대신 입력해요.`
        : '이미 나온 말은 못 써요.';
    } else {
      if (titleEl) titleEl.textContent = `${curPlayer ? curPlayer.name : '상대'}님 차례예요`;
      if (subEl) subEl.textContent = '채팅을 보내거나 다음 말을 미리 적어 둘 수 있어요.';
    }

    if (inputBar) inputBar.classList.toggle('hidden', gameOver);
    if (input) {
      input.disabled = gameOver;
      input.placeholder = canAct
        ? `${startLabel}로 시작하는 단어`
        : '채팅 또는 다음 단어 미리 입력';
      if (gameOver) {
        input.value = '';
      } else if (canAct && !isTurnTransitioning && !isRoundEnding && window.innerWidth > 760) {
        _setGameTimeout(() => {
          const el = document.getElementById('wc-input');
          const activeId = document.activeElement ? document.activeElement.id : '';
          if (el && !el.disabled && document.activeElement !== el && activeId !== 'game-chat-input') {
            el.focus();
          }
        }, 60);
      }
    }
    if (submit) {
      submit.textContent = canAct ? '내기' : '채팅';
      submit.disabled = gameOver || (canAct && (isValidating || isTurnTransitioning));
    }
  }

  function _startTurnTimer() {
    if (_dictState !== 'ready') return;
    _stopTimer();
    currentTurnLimit = _calcTurnLimit();
    turnTimeLeft = currentTurnLimit;
    lastTickTime = Date.now();
    _updateTimerBar();

    timerInterval = setInterval(() => {
      if (gameOver || _dictState !== 'ready') {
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
          const loserId = curPlayer ? curPlayer.id : (_context.myId || '');

          if (_isMyTurn()) {
            const myId = _context.myId || 'me';
            const iLost = String(loserId) === String(myId);
            if (!_isDevMode()) P2P.send({ type: 'wc_timeout', loserName, loserId });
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
    tb.style.width = `${(ratio * 100).toFixed(1)}%`;
  }

  function _onMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;

    if (_isHost() && !_isDevMode() && senderId && senderId !== 'host') {
      if (['wc_word', 'wc_invalid_attempt', 'wc_timeout'].includes(data.type)) {
        const curPlayer = playersList[currentTurnIndex];
        if (!curPlayer || String(curPlayer.id) !== String(senderId)) return;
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
      _renderAll();
    } else if (data.type === 'wc_word') {
      _stopTimer();
      if (data.scorerId && typeof data.scoreGain === 'number') {
        playerScores[data.scorerId] = (playerScores[data.scorerId] || 0) + data.scoreGain;
      }
      if (typeof data.totalTimeLeft === 'number') totalTimeLeft = data.totalTimeLeft;
      const incomingWord = String(data.word || '');
      const focusEl = document.getElementById('wc-focus-char');
      if (focusEl) {
        focusEl.textContent = incomingWord;
        focusEl.className = 'big1 is-word';
      }
      _promptOverride = {
        title: `${data.whoName || '상대방'}님이 냈어요`,
        sub: `"${incomingWord}" 다음 차례로 넘어가요.`
      };
      _updateTurnUI();
      if (typeof Sound !== 'undefined') {
        if (typeof Sound.play === 'function') {
          Sound.play(incomingWord.length >= 4 ? 'word.long' : 'word.ok');
        } else {
          Sound.playWordSubmit();
        }
      }
      _setGameTimeout(() => {
        if (gameOver) return;
        _promptOverride = null;
        _addWord(incomingWord, data.whoName || '상대방', false, data.nextTurnIndex, data.scorerId);
      }, 1000);
    } else if (data.type === 'wc_invalid_attempt') {
      _triggerWordError(data.word, data.playerName || '상대방', false, data.error);
    } else if (data.type === 'wc_timeout') {
      const myId = _context.myId || '';
      const loserId = data.loserId || '';
      const iLost = loserId
        ? String(loserId) === String(myId)
        : data.loserName === (_context.myNickname || '나');
      _stopTimer();
      _handleRoundEnd(!iLost, iLost ? null : myId, data.loserName || '상대방', loserId);
    } else if (data.type === 'wc_round_result') {
      if (data.roundWins) Object.assign(roundWins, data.roundWins);
      if (data.playerScores) Object.assign(playerScores, data.playerScores);
      _renderPlayers();
      _setGameTimeout(() => {
        if (gameOver) return;
        _startNextRound(data.nextRound, data.startWord);
      }, 2500);
    } else if (data.type === 'wc_snapshot') {
      words = data.words || words;
      usedWords = new Set(data.usedWords || []);
      currentTurnIndex = typeof data.currentTurnIndex === 'number' ? data.currentTurnIndex : currentTurnIndex;
      lastWord = data.lastWord || lastWord;
      if (typeof data.maxRounds === 'number' && data.maxRounds >= 1) {
        MAX_ROUNDS = Math.max(1, Math.min(20, data.maxRounds));
      }
      currentRound = data.currentRound || currentRound;
      if (data.roundWins) Object.assign(roundWins, data.roundWins);
      totalTimeLeft = typeof data.totalTimeLeft === 'number' ? data.totalTimeLeft : totalTimeLeft;
      gameOver = !!data.gameOver;
      _renderAll();
      if (!gameOver && _dictState === 'ready') _startTurnTimer();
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
      _renderAll();
      if (data.restartTimer && _dictState === 'ready') _startTurnTimer();
    } else if (data.type === 'wc_final') {
      if (data.roundWins) Object.assign(roundWins, data.roundWins);
      if (data.playerScores) Object.assign(playerScores, data.playerScores);
      if (!gameOver) {
        gameOver = true;
        const myId = _context.myId || '';
        const iWon = String(data.winnerId) === String(myId);
        _stopTimer();
        _promptOverride = {
          title: iWon ? '최종 승리했어요' : `${data.winnerName}님 최종 우승`,
          sub: '결과 화면으로 이동해요.'
        };
        _renderAll();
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

  function _handleRoundEnd(iWon, winnerId, loserName, loserIdParam) {
    if (isRoundEnding || gameOver) return;
    _stopTimer();
    isRoundEnding = true;
    isTurnTransitioning = false;
    const myId = _context.myId || '';
    const myName = _context.myNickname || '나';

    const loserIdActual = loserIdParam
      || (loserName ? (playersList.find(p => p.name === loserName)?.id || '') : '')
      || (iWon ? '' : myId);

    if (loserIdActual && playerScores[loserIdActual] !== undefined) {
      playerScores[loserIdActual] = Math.max(0, Math.floor(playerScores[loserIdActual] * 0.8));
    }

    playersList.forEach(p => {
      if (!loserIdActual || String(p.id) !== String(loserIdActual)) {
        roundWins[p.id] = (roundWins[p.id] || 0) + 1;
      }
    });

    const displayLoser = loserName || (iWon ? '상대방' : myName);
    _promptOverride = {
      title: _isDevMode()
        ? `${displayLoser}님 시간 초과`
        : (iWon ? `${currentRound}라운드 승리했어요` : `${displayLoser}님 시간 초과`),
      sub: currentRound < MAX_ROUNDS ? '잠시 후 다음 라운드를 시작해요.' : '최종 결과를 집계하고 있어요.'
    };
    _renderPlayers();
    _updateTurnUI();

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
            nextRound,
            startWord: nextStartWord
          });
        }
        _setGameTimeout(() => {
          if (gameOver) return;
          _startNextRound(nextRound, nextStartWord);
        }, 2500);
      } else {
        let maxScore = -1;
        let finalWinnerId = null;
        let finalWinnerName = '';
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
          P2P.send({ type: 'wc_final', winnerId: finalWinnerId, winnerName: finalWinnerName, roundWins: snap, playerScores: scoreSnap });
        }
        gameOver = true;
        const leaderboard = playersList.map(p => ({
          id: p.id,
          name: p.name,
          score: playerScores[p.id] || 0
        })).sort((a, b) => b.score - a.score);
        _setGameTimeout(() => {
          const myWon = String(finalWinnerId) === String(myId);
          _onResult && _onResult(myWon, `${finalWinnerName}님 최종 우승!`, leaderboard);
        }, 2000);
      }
    }
  }

  function _startNextRound(nextRound, startWord) {
    currentRound = nextRound || (currentRound + 1);
    words = [];
    usedWords = new Set();
    currentTurnIndex = 0;
    lastSubmitterId = '';
    totalTimeLeft = TOTAL_GAME_TIME;
    isValidating = false;
    isTurnTransitioning = false;
    isRoundEnding = false;
    _promptOverride = null;

    const initialWord = startWord || START_WORDS[Math.floor(Math.random() * START_WORDS.length)];
    usedWords.add(initialWord);
    lastWord = initialWord;
    words.push({ word: initialWord, playerName: '시작 단어', playerId: '' });

    _renderAll();
    if (typeof Sound !== 'undefined') Sound.startBgm('wordchain');
    _startTurnTimer();
  }

  function _updateRoundBadge() {
    const badge = document.getElementById('wc-round-badge');
    if (badge) badge.textContent = `${currentRound}라운드 / ${MAX_ROUNDS}`;
  }

  function destroy() {
    _initSeq += 1;
    _stopTimer();
    _clearAllPendingTimers();
    isTurnTransitioning = false;
    if (typeof Sound !== 'undefined') Sound.startBgm('lobby');
    P2P.offMessage(_onMessage);
    rootEl = null;
    containerEl = null;
  }

  function rematch() {
    const c = document.getElementById('game-content');
    if (c) init(c, _onResult, _context);
  }

  function removePlayer(playerId) {
    if (gameOver) return;
    const idx = playersList.findIndex(p => String(p.id) === String(playerId));
    if (idx === -1) return;

    const wasCurrentTurn = idx === currentTurnIndex;
    playersList.splice(idx, 1);
    if (playersList.length === 0) return;

    if (idx < currentTurnIndex) {
      currentTurnIndex = Math.max(0, currentTurnIndex - 1);
    } else if (currentTurnIndex >= playersList.length) {
      currentTurnIndex = 0;
    }

    if (playersList.length === 1) {
      _stopTimer();
      gameOver = true;
      const winner = playersList[0];
      const myId = _context.myId || '';
      const isSpectator = !(_context && _context.isDevMode) && !!(_context && _context.isSpectator);
      const iWon = !isSpectator && ((String(winner.id) === String(myId)) || (winner.isHost && _isHost()));
      const reason = iWon ? '상대방이 나가서 승리했어요!' : `${winner.name}님 자동 승리!`;
      _promptOverride = {
        title: iWon ? '상대방이 나가서 승리했어요' : `${winner.name}님 자동 승리`,
        sub: '결과 화면으로 이동해요.'
      };
      _renderAll();
      _setGameTimeout(() => { _onResult && _onResult(iWon, reason); }, 700);
      return;
    }

    if (wasCurrentTurn) {
      isValidating = false;
      isTurnTransitioning = false;
      _renderAll();
      if (_dictState === 'ready') _startTurnTimer();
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

    _renderAll();
  }

  function sendSnapshotTo(targetPeerId) {
    if (!_isHost()) return;
    P2P.send({
      type: 'wc_snapshot',
      words,
      usedWords: Array.from(usedWords),
      currentTurnIndex,
      lastWord,
      currentRound,
      maxRounds: MAX_ROUNDS,
      roundWins,
      totalTimeLeft,
      gameOver
    }, targetPeerId);
  }

  return { init, destroy, rematch, sendSnapshotTo, removePlayer };
})();
