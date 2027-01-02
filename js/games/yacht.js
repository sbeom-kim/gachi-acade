/**
 * yacht.js — 요트 다이스 (배치 T 다크: 짙은 청록 바탕 · 깔끔한 SVG 주사위 · 한국어 2단 점수표 · 우측 무경계 채팅)
 * - 검은 상자·빨간 펠트 바닥·영어 족보 제거
 * - 적을 수 있는 점수는 노란 칸(#ffe27a)으로 강조, 모바일에서는 숫자/족보 2묶음을 나란히 배치해 한 화면 완성
 * - 2~4인 실시간 P2P 동기화, 관전자 스냅샷, 12라운드·63점 보너스(+35) 규칙 유지
 */
const YachtGame = (() => {
  'use strict';

  const TOTAL_ROUNDS = 12;

  const UPPER_CATS = [
    { key: 'aces', name: '1의 합' },
    { key: 'deuces', name: '2의 합' },
    { key: 'threes', name: '3의 합' },
    { key: 'fours', name: '4의 합' },
    { key: 'fives', name: '5의 합' },
    { key: 'sixes', name: '6의 합' }
  ];

  const LOWER_CATS = [
    { key: 'choice', name: '초이스' },
    { key: 'fourKind', name: '포카드' },
    { key: 'fullHouse', name: '풀하우스' },
    { key: 'smallStraight', name: '스몰' },
    { key: 'largeStraight', name: '라지' },
    { key: 'yacht', name: '요트' }
  ];

  const ALL_CATS = [...UPPER_CATS, ...LOWER_CATS];
  const DIE_ANGLES = [-9, 12, -6, 8, -4];
  const KOREAN_COUNTERS = ['', '하나', '두 개', '세 개', '네 개', '다섯 개'];

  const PIP_COORDS = {
    1: [[35, 35]],
    2: [[19, 19], [51, 51]],
    3: [[19, 19], [35, 35], [51, 51]],
    4: [[19, 19], [51, 19], [19, 51], [51, 51]],
    5: [[19, 19], [51, 51], [51, 19], [19, 51], [35, 35]],
    6: [[19, 19], [51, 19], [19, 35], [51, 35], [19, 51], [51, 51]]
  };

  let _container = null;
  let _rootEl = null;
  let _onResult = null;
  let _context = null;

  let isHost = false;
  let myId = '';
  let players = [];
  let currentTurnIdx = 0;
  let currentRound = 1;

  let diceValues = [1, 2, 3, 4, 5];
  let keptDice = [false, false, false, false, false];
  let keeperSlotOfDie = [null, null, null, null, null];
  let rollsLeft = 3;
  let isRolling = false;
  let isGameOver = false;
  let rollTimer = null;
  let finishGameTimer = null;
  let scoreSheets = {};

  function _escapeHtml(str) {
    if (window.GachiStage && typeof window.GachiStage.escapeHtml === 'function') {
      return window.GachiStage.escapeHtml(str);
    }
    return String(str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[m]);
  }

  function _isDevMode() {
    return !!(_context && _context.isDevMode);
  }

  function _isSpectator() {
    return !_isDevMode() && !!(_context && _context.isSpectator);
  }

  function _isMyTurn() {
    if (_isDevMode()) return true;
    if (_isSpectator()) return false;
    const curPlayer = players[currentTurnIdx];
    if (!curPlayer) return false;
    return String(curPlayer.id) === String(myId);
  }

  function _rollFairDie1to6() {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function' && typeof Uint32Array !== 'undefined') {
      const buf = new Uint32Array(1);
      const limit = 4294967292;
      while (true) {
        crypto.getRandomValues(buf);
        if (buf[0] < limit) return 1 + (buf[0] % 6);
      }
    }
    return Math.max(1, Math.min(6, 1 + Math.floor(Math.random() * 6)));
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

  function _eunNeun(word) {
    return `${word}${_hasBatchim(word) ? '은' : '는'}`;
  }

  function _dieSvg(val, angleDeg) {
    const safeVal = Math.max(1, Math.min(6, Number(val) || 1));
    const pips = PIP_COORDS[safeVal] || PIP_COORDS[1];
    const circles = pips.map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="6" fill="#16181b"/>`).join('');
    return `<svg class="die" viewBox="0 0 70 74" role="img" aria-label="${safeVal}"><g transform="rotate(${angleDeg} 35 36)"><rect x="5" y="8" width="60" height="60" rx="10" fill="#0c1a20" opacity=".4"/><rect x="5" y="5" width="60" height="60" rx="10" fill="#fbfaf6"/>${circles}</g></svg>`;
  }

  /* ═══════════════════════════════════════════════════════════════
     1. 초기화 & 생명주기
     ═══════════════════════════════════════════════════════════════ */
  function init(container, onResult, context) {
    _container = container;
    _onResult = onResult;
    _context = context || {};

    const isDev = _isDevMode();
    isHost = isDev || !!(_context && _context.isHost) || (typeof P2P !== 'undefined' && typeof P2P.isHost === 'function' && P2P.isHost());
    myId = String((_context && _context.myId) || (typeof P2P !== 'undefined' && typeof P2P.getMyId === 'function' ? P2P.getMyId() : '') || 'host');
    players = (_context.players && _context.players.length > 0)
      ? _context.players.slice(0, 4).map((p) => ({
          id: String(p.id),
          name: p.name || '플레이어',
          isHost: !!p.isHost,
          avatarIcon: p.avatarIcon || 'ga-avatar ga-av-dog',
          avatarColor: p.avatarColor || '#38a169',
          profileCard: p.profileCard || 'default',
          avatarFrame: p.avatarFrame || 'default'
        }))
      : [{ id: myId, name: _context.myNickname || '나', isHost: true, avatarIcon: 'ga-avatar ga-av-cat', avatarColor: '#1560a0' }];

    if (rollTimer) { clearTimeout(rollTimer); rollTimer = null; }
    if (finishGameTimer) { clearTimeout(finishGameTimer); finishGameTimer = null; }

    currentTurnIdx = 0;
    currentRound = 1;
    isGameOver = false;

    scoreSheets = {};
    players.forEach((p) => {
      scoreSheets[p.id] = {};
      ALL_CATS.forEach((cat) => { scoreSheets[p.id][cat.key] = null; });
    });

    _resetTurnState();
    _renderShell();

    if (typeof P2P !== 'undefined' && typeof P2P.onMessage === 'function') {
      P2P.offMessage(_onMessage);
      P2P.onMessage(_onMessage);
    }

    document.removeEventListener('keydown', _onKeyDown);
    document.addEventListener('keydown', _onKeyDown);

    _renderStage();
  }

  function destroy() {
    if (rollTimer) { clearTimeout(rollTimer); rollTimer = null; }
    if (finishGameTimer) { clearTimeout(finishGameTimer); finishGameTimer = null; }
    document.removeEventListener('keydown', _onKeyDown);
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onMessage);
    }
    isGameOver = true;
    _rootEl = null;
    if (_container) {
      _container.innerHTML = '';
      _container = null;
    }
  }

  function _onKeyDown(e) {
    if (isGameOver || !_isMyTurn()) return;
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
    if (e.code === 'Space') {
      if (rollsLeft > 0 && !isRolling && keptDice.some((k) => !k)) {
        e.preventDefault();
        _triggerRoll();
      }
    } else if (/^[1-5]$/.test(e.key)) {
      if (rollsLeft < 3 && !isRolling) {
        _toggleKeep(parseInt(e.key, 10) - 1, true);
      }
    }
  }

  function _resetTurnState() {
    if (rollTimer) { clearTimeout(rollTimer); rollTimer = null; }
    diceValues = [1, 2, 3, 4, 5];
    keptDice = [false, false, false, false, false];
    keeperSlotOfDie = [null, null, null, null, null];
    rollsLeft = 3;
    isRolling = false;
  }

  /* ═══════════════════════════════════════════════════════════════
     2. 점수 계산
     ═══════════════════════════════════════════════════════════════ */
  function _calculateCategoryScore(catKey, dice) {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    let sum = 0;
    dice.forEach((v) => {
      if (v >= 1 && v <= 6) {
        counts[v]++;
        sum += v;
      }
    });

    switch (catKey) {
      case 'aces': return counts[1] * 1;
      case 'deuces': return counts[2] * 2;
      case 'threes': return counts[3] * 3;
      case 'fours': return counts[4] * 4;
      case 'fives': return counts[5] * 5;
      case 'sixes': return counts[6] * 6;
      case 'choice': return sum;
      case 'fourKind': return counts.some((c) => c >= 4) ? sum : 0;
      case 'fullHouse': {
        const has3 = counts.includes(3);
        const has2 = counts.includes(2);
        const has5 = counts.includes(5);
        return (has3 && has2) || has5 ? sum : 0;
      }
      case 'smallStraight': {
        const s1 = counts[1] && counts[2] && counts[3] && counts[4];
        const s2 = counts[2] && counts[3] && counts[4] && counts[5];
        const s3 = counts[3] && counts[4] && counts[5] && counts[6];
        return (s1 || s2 || s3) ? 15 : 0;
      }
      case 'largeStraight': {
        const l1 = counts[1] && counts[2] && counts[3] && counts[4] && counts[5];
        const l2 = counts[2] && counts[3] && counts[4] && counts[5] && counts[6];
        return (l1 || l2) ? 30 : 0;
      }
      case 'yacht': return counts.includes(5) ? 50 : 0;
      default: return 0;
    }
  }

  function _calculateUpperSubtotal(playerId) {
    const sheet = scoreSheets[playerId] || {};
    let sub = 0;
    UPPER_CATS.forEach((c) => {
      if (typeof sheet[c.key] === 'number') sub += sheet[c.key];
    });
    return sub;
  }

  function _calculateTotalScore(playerId) {
    const sheet = scoreSheets[playerId] || {};
    let total = 0;
    ALL_CATS.forEach((c) => {
      if (typeof sheet[c.key] === 'number') total += sheet[c.key];
    });
    if (_calculateUpperSubtotal(playerId) >= 63) total += 35;
    return total;
  }

  /* ═══════════════════════════════════════════════════════════════
     3. 게임 액션 (굴리기 · 보관 토글 · 점수 기록)
     ═══════════════════════════════════════════════════════════════ */
  function _toggleKeep(idx, isLocal) {
    if (isGameOver || isRolling || rollsLeft === 3) return;
    if (idx < 0 || idx > 4) return;

    if (keptDice[idx]) {
      keptDice[idx] = false;
      keeperSlotOfDie[idx] = null;
    } else {
      const occupied = [];
      for (let i = 0; i < 5; i++) {
        if (keptDice[i] && keeperSlotOfDie[i] !== null) occupied.push(keeperSlotOfDie[i]);
      }
      const freeSlot = [0, 1, 2, 3, 4].find((s) => !occupied.includes(s));
      keeperSlotOfDie[idx] = freeSlot !== undefined ? freeSlot : 0;
      keptDice[idx] = true;
    }

    if (typeof Sound !== 'undefined' && typeof Sound.playPop === 'function') Sound.playPop();
    _renderStage();

    if (isLocal && !_isDevMode() && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({
        type: 'YACHT_TOGGLE_KEEP',
        idx,
        kept: keptDice[idx],
        keptDice: [...keptDice],
        keeperSlotOfDie: [...keeperSlotOfDie]
      });
    }
  }

  function _triggerRoll() {
    if (!_isMyTurn() || rollsLeft <= 0 || isRolling || isGameOver) return;
    const unheld = [];
    for (let i = 0; i < 5; i++) {
      if (!keptDice[i]) unheld.push(i);
    }
    if (unheld.length === 0) return;

    const nextVals = [...diceValues];
    unheld.forEach((i) => { nextVals[i] = _rollFairDie1to6(); });
    const nextRollsLeft = Math.max(0, rollsLeft - 1);

    if (!_isDevMode() && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({
        type: 'YACHT_ROLL_RESULT',
        diceValues: nextVals,
        keptDice: [...keptDice],
        keeperSlotOfDie: [...keeperSlotOfDie],
        rollsLeft: nextRollsLeft
      });
    }

    _animateRollTo(nextVals, nextRollsLeft);
  }

  function _animateRollTo(nextVals, nextRollsLeft) {
    if (rollTimer) { clearTimeout(rollTimer); rollTimer = null; }
    isRolling = true;
    rollsLeft = nextRollsLeft;
    if (typeof Sound !== 'undefined') {
      if (typeof Sound.playStart === 'function') Sound.playStart();
      else if (typeof Sound.playPop === 'function') Sound.playPop();
    }
    _renderStage();

    rollTimer = setTimeout(() => {
      rollTimer = null;
      if (isGameOver) return;
      diceValues = nextVals;
      isRolling = false;
      if (typeof Sound !== 'undefined' && typeof Sound.playDiceAlign === 'function') {
        Sound.playDiceAlign(0);
      }
      _renderStage();
    }, 280);
  }

  function _confirmScore(catKey, isLocal) {
    if (isGameOver || isRolling || rollsLeft === 3) return;
    const curPlayer = players[currentTurnIdx];
    if (!curPlayer || !scoreSheets[curPlayer.id] || scoreSheets[curPlayer.id][catKey] !== null) return;

    const score = _calculateCategoryScore(catKey, diceValues);
    scoreSheets[curPlayer.id][catKey] = score;

    if (typeof Sound !== 'undefined' && typeof Sound.playWordSubmit === 'function') Sound.playWordSubmit();

    const nextTurn = (currentTurnIdx + 1) % players.length;
    const nextRound = nextTurn === 0 ? currentRound + 1 : currentRound;

    if (isLocal && !_isDevMode() && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({
        type: 'YACHT_CONFIRM_SCORE',
        catKey,
        score,
        playerId: curPlayer.id,
        nextTurnIdx: nextTurn,
        round: nextRound
      });
    }

    _advanceToNextTurn(nextTurn, nextRound);
  }

  function _advanceToNextTurn(forcedNextTurn, forcedRound) {
    if (typeof forcedNextTurn === 'number') {
      currentTurnIdx = forcedNextTurn;
      if (typeof forcedRound === 'number') currentRound = forcedRound;
    } else {
      currentTurnIdx = (currentTurnIdx + 1) % players.length;
      if (currentTurnIdx === 0) currentRound++;
    }

    if (currentRound > TOTAL_ROUNDS) {
      _finishGame();
      return;
    }

    _resetTurnState();
    _renderStage();
  }

  function _finishGame() {
    if (isGameOver) return;
    isGameOver = true;
    if (rollTimer) { clearTimeout(rollTimer); rollTimer = null; }
    _renderStage();

    const leaderboard = players.map((p) => ({
      id: p.id,
      name: p.name,
      score: _calculateTotalScore(p.id)
    })).sort((a, b) => b.score - a.score);

    const winner = leaderboard[0];
    const iWon = !!(winner && String(winner.id) === String(myId));

    if (typeof Sound !== 'undefined') {
      if (iWon && typeof Sound.playWin === 'function') Sound.playWin();
      else if (!iWon && typeof Sound.playLose === 'function') Sound.playLose();
    }

    if (finishGameTimer) clearTimeout(finishGameTimer);
    finishGameTimer = setTimeout(() => {
      finishGameTimer = null;
      if (_onResult) _onResult(iWon, null, leaderboard);
    }, 1500);
  }

  /* ═══════════════════════════════════════════════════════════════
     4. GachiStage T 다크 UI 렌더링
     ═══════════════════════════════════════════════════════════════ */
  function _renderShell() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="g T yacht dark" id="yacht-stage">
        <div class="in">
          <header class="hd">
            <h1>요트 다이스<span id="yh-round-meta">1라운드 / ${TOTAL_ROUNDS}</span></h1>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>
          <div class="op" id="yh-op-slot"></div>
          <main class="md" id="yh-md-slot"></main>
          <div class="hn"></div>
          <div class="me" id="yh-me-slot"></div>
          <footer class="ac">
            <div class="tt">
              <h2 id="yh-prompt-title">주사위를 굴려 보세요</h2>
              <p id="yh-prompt-sub">한 차례에 세 번까지 굴릴 수 있어요.</p>
            </div>
            <div class="bt" id="yh-action-btns"></div>
          </footer>
        </div>
      </div>
    `;

    _rootEl = document.getElementById('yacht-stage');
    if (window.GachiStage && _rootEl) {
      window.GachiStage.bindHeaderActions(_rootEl, {
        onRules: () => {
          window.GachiStage.openRulesModal(_rootEl, {
            id: 'yacht-rules-modal',
            title: '요트 다이스 규칙',
            sections: [
              {
                heading: '진행',
                lines: [
                  '한 차례에 주사위 5개를 최대 세 번까지 굴릴 수 있습니다.',
                  '남겨 두고 싶은 주사위는 눌러 아래 칸에 보관하고, 나머지 주사위만 다시 굴립니다.'
                ]
              },
              {
                heading: '숫자 63점 보너스',
                lines: ['1의 합부터 6의 합까지 소계가 63점 이상이면 보너스 35점을 추가로 얻습니다.']
              },
              {
                heading: '족보 점수',
                lines: [
                  '초이스(모든 눈 합), 포카드(같은 눈 4개 이상, 눈 합), 풀하우스(3개+2개, 눈 합).',
                  '스몰(4개 연속 15점), 라지(5개 연속 30점), 요트(5개 모두 같음 50점). 총 12라운드 뒤 점수가 가장 높은 사람이 이깁니다.'
                ]
              }
            ]
          });
        }
      });
    }
  }

  function _getViewPlayer() {
    if (_isDevMode()) return players[currentTurnIdx] || players[0];
    return players.find((p) => String(p.id) === String(myId)) || players[0];
  }

  function _describeHandHeadline() {
    if (isGameOver) {
      const top = [...players].sort((a, b) => _calculateTotalScore(b.id) - _calculateTotalScore(a.id))[0];
      return top ? `${top.name} 승리!` : '경기가 끝났어요';
    }
    if (!_isMyTurn()) {
      const cur = players[currentTurnIdx];
      return cur ? `${cur.name} 차례예요` : '차례를 기다리고 있어요';
    }
    if (isRolling) return '주사위를 굴리고 있어요';
    if (rollsLeft === 3) return '주사위를 굴려 보세요';

    const counts = [0, 0, 0, 0, 0, 0, 0];
    diceValues.forEach((v) => { if (v >= 1 && v <= 6) counts[v]++; });

    if (counts.includes(5)) return '요트! 50점이에요';
    if (_calculateCategoryScore('largeStraight', diceValues) === 30) return '라지 스트레이트! 30점이에요';
    if (_calculateCategoryScore('smallStraight', diceValues) === 15) return '스몰 스트레이트! 15점이에요';
    if (counts.includes(3) && counts.includes(2)) return '풀하우스가 완성됐어요';

    let bestFace = 0;
    let bestCnt = 0;
    for (let f = 6; f >= 1; f--) {
      if (counts[f] > bestCnt) {
        bestCnt = counts[f];
        bestFace = f;
      }
    }
    if (bestCnt >= 4) return `${bestFace}이 네 개 모였어요`;
    if (bestCnt === 3) {
      const post = (bestFace === 2 || bestFace === 4 || bestFace === 5) ? '가' : '이';
      return `${bestFace}${post} 세 개 모였어요`;
    }
    return rollsLeft > 0 ? '원하는 주사위를 눌러 보관하세요' : '점수표에서 한 칸을 골라 적으세요';
  }

  function _renderStage() {
    if (!_container || !window.GachiStage) return;

    const roundMeta = document.getElementById('yh-round-meta');
    if (roundMeta) {
      roundMeta.textContent = `${Math.min(currentRound, TOTAL_ROUNDS)}라운드 / ${TOTAL_ROUNDS}`;
    }

    const curPlayer = players[currentTurnIdx] || players[0];
    const viewPlayer = _getViewPlayer();
    const myTurn = _isMyTurn();

    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(currentTurnIdx);
    }

    // 1. 상단 상대 좌석 (.op: 3~4인일 때만 표시, 2인은 점수표+하단 줄에서 모두 확인)
    const opSlot = document.getElementById('yh-op-slot');
    if (opSlot) {
      if (players.length >= 3) {
        const opps = players.filter((p) => !viewPlayer || String(p.id) !== String(viewPlayer.id));
        opSlot.innerHTML = opps.map((p) => {
          const isTurn = !isGameOver && curPlayer && String(curPlayer.id) === String(p.id);
          return window.GachiStage.renderPlayerStrip({
            player: p,
            subText: isTurn ? '굴리는 중' : '합계',
            bigHtml: String(_calculateTotalScore(p.id)),
            isTurn
          });
        }).join('');
      } else {
        opSlot.innerHTML = '';
      }
    }

    // 2. 중앙 주사위 + 한국어 2단 점수표 (.md)
    const mdSlot = document.getElementById('yh-md-slot');
    if (mdSlot) {
      const canToggleDice = myTurn && rollsLeft < 3 && !isRolling && !isGameOver;

      // 굴린 주사위 줄 (.dr)
      const rolledIndices = [];
      for (let i = 0; i < 5; i++) {
        if (!keptDice[i]) rolledIndices.push(i);
      }
      const rolledHtml = rolledIndices.map((idx, pos) => {
        const val = diceValues[idx] || (idx + 1);
        const angle = DIE_ANGLES[pos % DIE_ANGLES.length];
        return `<button type="button" class="die-btn${isRolling ? ' is-rolling' : ''}" data-die-idx="${idx}" aria-label="${val}번 주사위${canToggleDice ? ' 보관' : ''}"${canToggleDice ? '' : ' disabled'}>${_dieSvg(val, angle)}</button>`;
      }).join('');

      // 보관 슬롯 줄 (.dr.sm): 보관 주사위(고정 슬롯) + 빈 .hole
      const keptSlotsHtml = [0, 1, 2, 3, 4].map((slotIdx) => {
        const dieIdx = keeperSlotOfDie.indexOf(slotIdx);
        if (dieIdx !== -1 && keptDice[dieIdx]) {
          const val = diceValues[dieIdx] || 1;
          return `<button type="button" class="die-btn" data-die-idx="${dieIdx}" aria-label="보관한 ${val}번 주사위${canToggleDice ? ' 꺼내기' : ''}"${canToggleDice ? '' : ' disabled'}>${_dieSvg(val, 0)}</button>`;
        }
        return '<span class="hole" aria-hidden="true"></span>';
      }).join('');

      // 점수표 표시 대상 플레이어 정렬 (내 열을 항상 첫 번째에 배치)
      const orderedSheetPlayers = viewPlayer
        ? [viewPlayer, ...players.filter((p) => String(p.id) !== String(viewPlayer.id))]
        : [...players];

      const colLabel = (p) => {
        if (!_isSpectator() && !_isDevMode() && String(p.id) === String(myId)) return '나';
        return p.name;
      };

      const renderRows = (cats) => cats.map((cat) => {
        const cells = orderedSheetPlayers.map((p) => {
          const sheet = scoreSheets[p.id] || {};
          const confirmed = sheet[cat.key];
          if (typeof confirmed === 'number') {
            return `<td>${confirmed === 0 ? '<span class="z">0</span>' : confirmed}</td>`;
          }
          const isTurnOwner = curPlayer && String(p.id) === String(curPlayer.id);
          const canPick = myTurn && isTurnOwner && rollsLeft < 3 && !isRolling && !isGameOver;
          if (canPick) {
            const preview = _calculateCategoryScore(cat.key, diceValues);
            return `<td><button type="button" class="yh-pick${preview === 0 ? ' is-zero' : ''}" data-cat="${cat.key}" aria-label="${cat.name} ${preview}점 적기">${preview}</button></td>`;
          }
          return '<td></td>';
        }).join('');
        return `<tr><th scope="row">${cat.name}</th>${cells}</tr>`;
      }).join('');

      const upperHeads = orderedSheetPlayers.map((p) => `<th scope="col">${_escapeHtml(colLabel(p))}</th>`).join('');
      const bonusCells = orderedSheetPlayers.map((p) => {
        const sub = _calculateUpperSubtotal(p.id);
        return `<td>${sub >= 63 ? `${sub}+35` : sub}</td>`;
      }).join('');
      const totalCells = orderedSheetPlayers.map((p) => `<td>${_calculateTotalScore(p.id)}</td>`).join('');

      mdSlot.innerHTML = `
        <div class="dc">
          <div class="dr">${rolledHtml}</div>
          <div class="dr sm">${keptSlotsHtml}</div>
        </div>
        <div class="sh${orderedSheetPlayers.length >= 3 ? ' is-multi' : ''}">
          <table>
            <thead><tr><th scope="col">숫자</th>${upperHeads}</tr></thead>
            <tbody>
              ${renderRows(UPPER_CATS)}
              <tr class="s"><th scope="row">63점 보너스</th>${bonusCells}</tr>
            </tbody>
          </table>
          <table>
            <thead><tr><th scope="col">족보</th>${upperHeads}</tr></thead>
            <tbody>
              ${renderRows(LOWER_CATS)}
              <tr class="s"><th scope="row">합계</th>${totalCells}</tr>
            </tbody>
          </table>
        </div>
      `;

      mdSlot.querySelectorAll('.die-btn[data-die-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          _toggleKeep(Number(btn.dataset.dieIdx), true);
        });
      });
      mdSlot.querySelectorAll('.yh-pick[data-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          _confirmScore(btn.dataset.cat, true);
        });
      });
    }

    // 3. 하단 내 좌석 (.me)
    const meSlot = document.getElementById('yh-me-slot');
    if (meSlot && viewPlayer) {
      const isMeTurn = !isGameOver && curPlayer && String(curPlayer.id) === String(viewPlayer.id);
      const myTotal = _calculateTotalScore(viewPlayer.id);
      const otherOpps = players.filter((p) => String(p.id) !== String(viewPlayer.id));
      let subText = '합계';
      if (otherOpps.length === 1) {
        subText = `합계, ${_eunNeun(otherOpps[0].name)} ${_calculateTotalScore(otherOpps[0].id)}`;
      } else if (_isSpectator()) {
        subText = '관전 중';
      }

      meSlot.innerHTML = window.GachiStage.renderPlayerStrip({
        player: viewPlayer,
        nameOverride: _isSpectator() ? viewPlayer.name : (_isDevMode() ? viewPlayer.name : '나'),
        subText,
        bigHtml: String(myTotal),
        isTurn: isMeTurn
      });
    }

    // 4. 하단 행동 막대 (.ac)
    const titleEl = document.getElementById('yh-prompt-title');
    const subEl = document.getElementById('yh-prompt-sub');
    const btnsEl = document.getElementById('yh-action-btns');
    if (titleEl && subEl && btnsEl) {
      titleEl.textContent = _describeHandHeadline();

      const unkeptCount = keptDice.filter((k) => !k).length;
      if (isGameOver) {
        subEl.textContent = '잠시 후 결과 화면으로 넘어갑니다.';
        btnsEl.innerHTML = '';
      } else if (!myTurn) {
        subEl.textContent = `남은 굴림 ${rollsLeft}번 · 상대가 주사위를 고르고 있어요.`;
        btnsEl.innerHTML = '';
      } else if (rollsLeft === 3) {
        subEl.textContent = '한 차례에 세 번까지 굴릴 수 있어요.';
        btnsEl.innerHTML = `<button type="button" class="go" id="btn-yh-roll"${isRolling ? ' disabled' : ''}>주사위 굴리기</button>`;
      } else if (rollsLeft > 0) {
        const remTxt = rollsLeft === 2 ? '두 번' : '한 번';
        if (unkeptCount === 0) {
          subEl.textContent = '보관한 주사위를 누르면 다시 뺄 수 있어요. 노란 칸을 누르면 바로 적어요.';
          btnsEl.innerHTML = '<button type="button" class="go" disabled>모두 보관됨</button>';
        } else {
          subEl.textContent = `${remTxt} 더 굴릴 수 있어요. 노란 칸을 누르면 바로 적어요.`;
          const cntWord = KOREAN_COUNTERS[unkeptCount] || `${unkeptCount}개`;
          btnsEl.innerHTML = `<button type="button" class="go" id="btn-yh-roll"${isRolling ? ' disabled' : ''}>${cntWord} 다시 굴리기</button>`;
        }
      } else {
        subEl.textContent = '남은 굴림이 없어요. 점수표에서 한 칸을 골라 적어 주세요.';
        btnsEl.innerHTML = '<button type="button" class="go" disabled>점수표에서 고르세요</button>';
      }

      const rollBtn = document.getElementById('btn-yh-roll');
      if (rollBtn) {
        rollBtn.addEventListener('click', _triggerRoll);
      }
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     5. P2P 동기화 & 스냅샷 & 탈주 처리
     ═══════════════════════════════════════════════════════════════ */
  function _onMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;

    if (isHost && senderId && senderId !== 'host') {
      if (['YACHT_START_SHAKE', 'YACHT_SHAKE_MOVE', 'YACHT_CANCEL_SHAKE', 'YACHT_ROLL_RESULT', 'YACHT_TOGGLE_KEEP', 'YACHT_CONFIRM_SCORE'].includes(data.type)) {
        const curPlayer = players[currentTurnIdx];
        if (!curPlayer || String(curPlayer.id) !== String(senderId)) return;
        if (data.type === 'YACHT_CONFIRM_SCORE') {
          const validScore = (typeof data.score === 'number' && Number.isFinite(data.score))
            ? Math.max(0, Math.min(50, Math.floor(data.score)))
            : 0;
          data = { ...data, playerId: curPlayer.id, score: validScore };
        }
        P2P.send(data, null, senderId);
      }
    }

    switch (data.type) {
      case 'YACHT_ROLL_RESULT': {
        if (_isMyTurn() || rollsLeft <= 0 || isGameOver) break;
        const clampedRollsLeft = typeof data.rollsLeft === 'number'
          ? Math.max(0, Math.min(rollsLeft - 1, Math.floor(data.rollsLeft)))
          : Math.max(0, rollsLeft - 1);
        const rawKeep = Array.isArray(data.keptDice) ? data.keptDice.slice(0, 5).map(Boolean) : keptDice;
        const sanitizedVals = diceValues.map((prev, i) => {
          if (rawKeep[i] && rollsLeft < 3) return prev;
          const v = Array.isArray(data.diceValues) ? Math.floor(Number(data.diceValues[i])) : prev;
          return (v >= 1 && v <= 6) ? v : prev;
        });
        keptDice = rawKeep;
        if (Array.isArray(data.keeperSlotOfDie)) keeperSlotOfDie = data.keeperSlotOfDie.slice(0, 5);
        _animateRollTo(sanitizedVals, clampedRollsLeft);
        break;
      }

      case 'YACHT_TOGGLE_KEEP':
        if (_isMyTurn()) break;
        if (Number.isInteger(data.idx) && data.idx >= 0 && data.idx < 5 && typeof data.kept === 'boolean') {
          keptDice[data.idx] = data.kept;
        }
        if (Array.isArray(data.keptDice)) keptDice = data.keptDice.slice(0, 5).map(Boolean);
        if (Array.isArray(data.keeperSlotOfDie)) keeperSlotOfDie = data.keeperSlotOfDie.slice(0, 5);
        if (typeof Sound !== 'undefined' && typeof Sound.playPop === 'function') Sound.playPop();
        _renderStage();
        break;

      case 'YACHT_CONFIRM_SCORE': {
        if (_isMyTurn()) break;
        const curPlayer = players[currentTurnIdx];
        const targetId = curPlayer ? curPlayer.id : data.playerId;
        if (targetId && scoreSheets[targetId] && typeof data.catKey === 'string' &&
            Object.prototype.hasOwnProperty.call(scoreSheets[targetId], data.catKey)) {
          const safeScore = (typeof data.score === 'number' && Number.isFinite(data.score))
            ? Math.max(0, Math.min(50, Math.floor(data.score)))
            : 0;
          scoreSheets[targetId][data.catKey] = safeScore;
        }
        if (typeof Sound !== 'undefined' && typeof Sound.playWordSubmit === 'function') Sound.playWordSubmit();
        _advanceToNextTurn(data.nextTurnIdx, data.round);
        break;
      }

      case 'YACHT_SNAPSHOT':
        if (data.scoreSheets) scoreSheets = data.scoreSheets;
        if (typeof data.currentTurnIdx === 'number') currentTurnIdx = data.currentTurnIdx;
        if (typeof data.currentRound === 'number') currentRound = data.currentRound;
        if (Array.isArray(data.diceValues)) diceValues = data.diceValues;
        if (Array.isArray(data.keptDice)) keptDice = data.keptDice;
        if (Array.isArray(data.keeperSlotOfDie)) keeperSlotOfDie = data.keeperSlotOfDie;
        if (typeof data.rollsLeft === 'number') rollsLeft = data.rollsLeft;
        _renderStage();
        break;
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (!isHost || typeof P2P === 'undefined' || typeof P2P.send !== 'function') return;
    P2P.send({
      type: 'YACHT_SNAPSHOT',
      scoreSheets,
      currentTurnIdx,
      currentRound,
      diceValues,
      keptDice,
      keeperSlotOfDie,
      rollsLeft
    }, targetPeerId);
  }

  function removePlayer(playerId) {
    if (isGameOver) return;
    const idx = players.findIndex((p) => String(p.id) === String(playerId));
    if (idx === -1) return;
    players.splice(idx, 1);
    if (players.length === 0) return;
    if (idx < currentTurnIdx) currentTurnIdx = Math.max(0, currentTurnIdx - 1);
    else if (currentTurnIdx >= players.length) currentTurnIdx = 0;
    if (players.length === 1) {
      isGameOver = true;
      _renderStage();
      const winner = players[0];
      const iWon = String(winner.id) === String(myId) || (winner.isHost && isHost);
      if (finishGameTimer) clearTimeout(finishGameTimer);
      finishGameTimer = setTimeout(() => {
        finishGameTimer = null;
        if (_onResult) _onResult(iWon);
      }, 1500);
      return;
    }
    _renderStage();
  }

  return {
    init,
    destroy,
    sendSnapshotTo,
    removePlayer,
    _debug: {
      getState: () => ({ currentRound, currentTurnIdx, diceValues, keptDice, keeperSlotOfDie, rollsLeft, scoreSheets, players }),
      setDemoState: (patch) => {
        if (rollTimer) { clearTimeout(rollTimer); rollTimer = null; }
        isRolling = false;
        if (typeof patch.currentRound === 'number') currentRound = patch.currentRound;
        if (typeof patch.currentTurnIdx === 'number') currentTurnIdx = patch.currentTurnIdx;
        if (Array.isArray(patch.diceValues)) diceValues = [...patch.diceValues];
        if (Array.isArray(patch.keptDice)) keptDice = [...patch.keptDice];
        if (Array.isArray(patch.keeperSlotOfDie)) keeperSlotOfDie = [...patch.keeperSlotOfDie];
        if (typeof patch.rollsLeft === 'number') rollsLeft = patch.rollsLeft;
        if (patch.scoreSheets) scoreSheets = JSON.parse(JSON.stringify(patch.scoreSheets));
        _renderStage();
      }
    }
  };
})();
if (typeof window !== 'undefined') window.YachtGame = YachtGame;
