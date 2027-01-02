/**
 * baskin31.js — 베스킨라빈스 31 (배치 W: PC 좌 참가자·정중앙 큰 숫자/31칸 줄·우 무경계 채팅 / 모바일 7열 31칸 버튼)
 * - 현재 숫자를 화면 가득 크게 보여주고, 31칸 숫자 줄에서 다음 1~3개 숫자를 직접 눌러 부를 수 있음
 * - P2P: { type:'br31_pick', count, nextTurnIndex, whoName } | { type:'br31_snapshot' } | { type:'br31_rematch' }
 */
const Baskin31Game = (() => {
  'use strict';

  const MAX_NUM = 31;

  let _container = null;
  let _rootEl = null;
  let currentNum = 0;
  let currentTurnIndex = 0;
  let playersList = [];
  let gameOver = false;
  let calledNums = [];
  let lastCalledByPlayer = {}; // playerId -> "17, 18"
  let loserPlayerId = null;
  let _onResult = null;
  let _context = null;
  let _resultTimer = null;

  function _isDevMode() {
    return Boolean(_context && _context.isDevMode);
  }

  function _isHost() {
    return Boolean((_context && (_context.isHost || _context.isDevMode)) || (typeof P2P !== 'undefined' && typeof P2P.isHost === 'function' && P2P.isHost()));
  }

  function _isActualMyTurn() {
    if (_context && _context.isSpectator && !_isDevMode()) return false;
    if (!playersList || playersList.length === 0) return false;
    const safeIdx = ((currentTurnIndex % playersList.length) + playersList.length) % playersList.length;
    const curPlayer = playersList[safeIdx];
    if (!curPlayer) return false;
    const myId = (_context && _context.myId) || 'me';
    return String(curPlayer.id) === String(myId) || (curPlayer.isHost && _isHost());
  }

  function _isMyTurn() {
    if (_isDevMode()) return true;
    return _isActualMyTurn();
  }

  function init(container, onResult, context) {
    if (_resultTimer) {
      clearTimeout(_resultTimer);
      _resultTimer = null;
    }
    _container = container;
    _onResult = onResult;
    _context = context || {};
    currentNum = 0;
    currentTurnIndex = 0;
    gameOver = false;
    calledNums = [];
    lastCalledByPlayer = {};
    loserPlayerId = null;

    playersList = (_context.players && _context.players.length > 0)
      ? _context.players.map((p) => ({
          id: String(p.id),
          name: p.name || '플레이어',
          isHost: !!p.isHost,
          avatarIcon: p.avatarIcon || 'ga-avatar ga-av-dog',
          avatarColor: p.avatarColor || '#38a169',
          profileCard: p.profileCard || 'default',
          avatarFrame: p.avatarFrame || 'default'
        }))
      : [{ id: 'host', name: '나', isHost: true, avatarIcon: 'ga-avatar ga-av-cat', avatarColor: '#1560a0' }];

    _renderShell();
    _renderStage();

    if (typeof P2P !== 'undefined' && typeof P2P.onMessage === 'function') {
      P2P.offMessage(_onMessage);
      P2P.onMessage(_onMessage);
    }
  }

  function _renderShell() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="g W baskin31" id="baskin31-stage">
        <div class="in">
          <header class="hd">
            <h1>베스킨라빈스 31<span>31을 부르면 져요</span></h1>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>
          <div class="op" id="br-op-slot"></div>
          <main class="md">
            <div class="n31">
              <div class="num" id="br-current">0</div>
              <ol id="br-progress"></ol>
            </div>
          </main>
          <footer class="ac">
            <div class="tt">
              <h2 id="br-prompt-title">어디까지 부를까요?</h2>
              <p id="br-prompt-sub">세 개까지 이어서 부를 수 있어요.</p>
            </div>
            <div class="bt" id="br-action-btns"></div>
          </footer>
        </div>
      </div>
    `;

    _rootEl = document.getElementById('baskin31-stage');
    if (window.GachiStage && _rootEl) {
      window.GachiStage.bindHeaderActions(_rootEl, {
        onRules: () => {
          window.GachiStage.openRulesModal(_rootEl, {
            id: 'baskin31-rules-modal',
            title: '베스킨라빈스 31 규칙',
            sections: [
              {
                heading: '진행',
                lines: ['1부터 시작해 차례대로 1개, 2개, 또는 3개까지 연속된 숫자를 이어서 부릅니다.']
              },
              {
                heading: '조작과 승패',
                lines: [
                  '가운데 31칸 숫자 줄에서 부를 끝 숫자를 직접 누르거나 아래 버튼을 눌러 부를 수 있습니다.',
                  '마지막 숫자 31을 부른 사람이 지고, 나머지 참가자들이 이깁니다.'
                ]
              }
            ]
          });
        }
      });
    }
  }

  function _pick(count, isInitiator) {
    if (gameOver) return;
    if (count < 1 || count > 3) return;
    const newNum = currentNum + count;
    if (newNum > MAX_NUM) return;

    const curPlayer = playersList[currentTurnIndex];
    const pickedRange = [];
    for (let n = currentNum + 1; n <= newNum; n++) {
      calledNums.push({ num: n, playerIndex: currentTurnIndex, playerId: curPlayer ? curPlayer.id : '' });
      pickedRange.push(n);
    }
    if (curPlayer) {
      lastCalledByPlayer[String(curPlayer.id)] = pickedRange.join(', ');
    }
    currentNum = newNum;

    if (typeof Sound !== 'undefined') {
      if (typeof Sound.play === 'function') {
        if (currentNum === MAX_NUM) Sound.play('count.end');
        else if (currentNum >= 27) Sound.play('count.risk');
        else Sound.play('count.select');
      } else if (typeof Sound.playBaskinPick === 'function') {
        Sound.playBaskinPick();
      }
    }

    if (currentNum === MAX_NUM) {
      gameOver = true;
      loserPlayerId = curPlayer ? String(curPlayer.id) : null;
      _renderStage();

      if (isInitiator && !_isDevMode() && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
        P2P.send({
          type: 'br31_pick',
          count,
          nextTurnIndex: currentTurnIndex,
          whoName: curPlayer ? curPlayer.name : '플레이어'
        });
      }

      const loserName = curPlayer ? curPlayer.name : '플레이어';
      const myId = (_context && _context.myId) || 'me';
      const iLost = curPlayer
        ? (String(curPlayer.id) === String(myId) || (curPlayer.isHost && _isHost()))
        : (loserName === ((_context && _context.myNickname) || '나'));

      if (_resultTimer) clearTimeout(_resultTimer);
      _resultTimer = setTimeout(() => {
        _resultTimer = null;
        if (_onResult) _onResult(!iLost, `${loserName}이 31을 불러서 패배했어요.`);
      }, 800);
      return;
    }

    const nextIdx = (currentTurnIndex + 1) % playersList.length;
    currentTurnIndex = nextIdx;

    if (isInitiator && !_isDevMode() && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({
        type: 'br31_pick',
        count,
        nextTurnIndex: nextIdx,
        whoName: curPlayer ? curPlayer.name : '플레이어'
      });
    }

    _renderStage();
  }

  function _renderStage() {
    if (!_container || !window.GachiStage) return;

    const myId = String((_context && _context.myId) || 'me');
    const isSpectator = Boolean(_context && _context.isSpectator && !_isDevMode());
    const curPlayer = playersList[currentTurnIndex] || playersList[0];
    const canAct = _isMyTurn() && !gameOver;
    const rem = MAX_NUM - currentNum;

    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(currentTurnIndex);
    }

    // 1. 참가자 레일 (.op: PC 좌측 레일 / 모바일 상단 줄)
    const opSlot = document.getElementById('br-op-slot');
    if (opSlot) {
      const len = playersList.length;
      opSlot.innerHTML = playersList.map((p, idx) => {
        const isMe = !isSpectator && !_isDevMode() && (String(p.id) === myId || (p.isHost && _isHost()));
        const isTurn = !gameOver && idx === currentTurnIndex;
        const isLoser = gameOver && loserPlayerId && String(p.id) === String(loserPlayerId);
        const rel = len > 0 ? ((idx - currentTurnIndex + len) % len) : 0;

        let subText = lastCalledByPlayer[String(p.id)] || '';
        if (isLoser) subText = '31 선언!';
        else if (isTurn) subText = isMe ? '내 차례' : '부르는 중';
        else if (!subText) {
          if (rel === 1) subText = '다음';
          else if (rel === 2) subText = '그다음';
          else subText = '대기 중';
        }

        return window.GachiStage.renderPlayerStrip({
          player: p,
          nameOverride: isMe ? '나' : p.name,
          subText,
          isTurn,
          isOut: isLoser
        });
      }).join('');
    }

    // 2. 큰 현재 숫자 & 31칸 인터랙티브 숫자 줄
    const curEl = document.getElementById('br-current');
    if (curEl) {
      curEl.textContent = String(currentNum);
    }

    const listEl = document.getElementById('br-progress');
    if (listEl) {
      let rows = '';
      for (let n = 1; n <= MAX_NUM; n++) {
        const isPassed = n <= currentNum;
        const isSelectable = canAct && n > currentNum && n <= Math.min(MAX_NUM, currentNum + 3);
        const isEnd = n === MAX_NUM;
        const cls = [
          isPassed ? 'x' : '',
          isSelectable ? 'can' : '',
          isEnd ? 'end' : ''
        ].filter(Boolean).join(' ');

        const ariaLabel = isSelectable
          ? `${n}까지 부르기`
          : (isEnd ? '31 (부르면 패배)' : (isPassed ? `${n} (지남)` : String(n)));

        rows += `<li class="${cls}"><button type="button" data-to="${n}" aria-label="${ariaLabel}"${isSelectable ? '' : ' disabled'}>${n}</button></li>`;
      }
      listEl.innerHTML = rows;

      listEl.querySelectorAll('li.can button[data-to]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!_isMyTurn() || gameOver) return;
          const target = Number(btn.dataset.to);
          const count = target - currentNum;
          if (count >= 1 && count <= 3) _pick(count, true);
        });
      });
    }

    // 3. 하단 행동 막대 (.ac)
    const titleEl = document.getElementById('br-prompt-title');
    const subEl = document.getElementById('br-prompt-sub');
    const btnsEl = document.getElementById('br-action-btns');
    if (titleEl && subEl && btnsEl) {
      if (gameOver) {
        const loser = playersList.find((p) => String(p.id) === String(loserPlayerId));
        titleEl.textContent = loser ? `${loser.name} 31 선언!` : '경기가 끝났어요';
        subEl.textContent = '잠시 후 결과 화면으로 넘어갑니다.';
        btnsEl.innerHTML = '';
      } else if (canAct) {
        const maxPick = Math.min(3, rem);
        if (rem === 1) {
          titleEl.textContent = '31만 남았어요';
          subEl.textContent = '이번 차례에 1개를 불러야 해요.';
        } else {
          titleEl.textContent = _isDevMode() && !_isActualMyTurn() && curPlayer
            ? `${curPlayer.name} 차례 · 몇 개 부를까요?`
            : '몇 개 부를까요?';
          subEl.textContent = maxPick === 3
            ? '1, 2, 3 버튼을 누르거나 위 숫자 줄을 눌러 주세요.'
            : `${maxPick}개까지 부를 수 있어요.`;
        }

        const parts = [];
        for (let c = 1; c <= 3; c++) {
          const disabled = c > maxPick;
          const target = Math.min(MAX_NUM, currentNum + c);
          const rangeText = c === 1 ? `${currentNum + 1}` : `${currentNum + 1}~${target}`;
          parts.push(`<button type="button" class="${c === 1 ? 'go' : 'al'}" data-count="${c}" aria-label="${c}개 부르기 (${rangeText})"${disabled ? ' disabled' : ''}>${c}</button>`);
        }
        btnsEl.innerHTML = parts.join('');

        btnsEl.querySelectorAll('button[data-count]').forEach((btn) => {
          btn.addEventListener('click', () => {
            if (!_isMyTurn() || gameOver || btn.disabled) return;
            _pick(Number(btn.dataset.count), true);
          });
        });
      } else {
        titleEl.textContent = curPlayer ? `${curPlayer.name} 차례예요` : '차례를 기다리고 있어요';
        subEl.textContent = `지금 ${currentNum}까지 불렀어요. 다음 차례를 기다려 주세요.`;
        btnsEl.innerHTML = '';
      }
    }
  }

  function _onMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;
    if (typeof P2P !== 'undefined' && typeof P2P.isHost === 'function' && P2P.isHost() && senderId && senderId !== 'host') {
      if (data.type === 'br31_pick') {
        const curPlayer = playersList[currentTurnIndex];
        if (!curPlayer || String(curPlayer.id) !== String(senderId)) return;
        const cnt = Number(data.count);
        if (!Number.isInteger(cnt) || cnt < 1 || cnt > 3) return;
        P2P.send(data, null, senderId);
      } else if (data.type === 'br31_rematch') {
        const isActive = playersList.some((p) => String(p.id) === String(senderId));
        if (!isActive) return;
        P2P.send(data, null, senderId);
      }
    }
    if (data.type === 'br31_pick') {
      if (gameOver) return;
      const cnt = Number(data.count);
      if (!Number.isInteger(cnt) || cnt < 1 || cnt > 3) return;
      _pick(cnt, false);
    } else if (data.type === 'br31_snapshot') {
      currentNum = data.currentNum || 0;
      currentTurnIndex = data.currentTurnIndex || 0;
      gameOver = !!data.gameOver;
      calledNums = Array.isArray(data.calledNums) ? data.calledNums : [];
      lastCalledByPlayer = (data.lastCalledByPlayer && typeof data.lastCalledByPlayer === 'object')
        ? { ...data.lastCalledByPlayer }
        : {};
      _renderStage();
    } else if (data.type === 'br31_rematch') {
      _doRematch();
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (typeof P2P === 'undefined' || typeof P2P.isHost !== 'function' || !P2P.isHost()) return;
    P2P.send({
      type: 'br31_snapshot',
      currentNum,
      currentTurnIndex,
      gameOver,
      calledNums,
      lastCalledByPlayer
    }, targetPeerId);
  }

  function rematch() {
    if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({ type: 'br31_rematch' });
    }
    _doRematch();
  }

  function _doRematch() {
    const c = document.getElementById('game-content');
    if (c) init(c, _onResult, _context);
  }

  function destroy() {
    if (_resultTimer) {
      clearTimeout(_resultTimer);
      _resultTimer = null;
    }
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onMessage);
    }
    _rootEl = null;
    if (_container) {
      _container.innerHTML = '';
      _container = null;
    }
  }

  function removePlayer(playerId) {
    if (gameOver) return;
    const idx = playersList.findIndex((p) => String(p.id) === String(playerId));
    if (idx === -1) return;
    playersList.splice(idx, 1);
    if (playersList.length === 0) return;
    if (idx < currentTurnIndex) {
      currentTurnIndex = Math.max(0, currentTurnIndex - 1);
    } else if (currentTurnIndex >= playersList.length) {
      currentTurnIndex = 0;
    }
    if (playersList.length === 1) {
      gameOver = true;
      _renderStage();
      const winner = playersList[0];
      const myId = (_context && _context.myId) || '';
      const iWon = String(winner.id) === String(myId) || (winner.isHost && _isHost());
      if (_resultTimer) clearTimeout(_resultTimer);
      _resultTimer = setTimeout(() => {
        _resultTimer = null;
        if (_onResult) _onResult(iWon);
      }, 1500);
      return;
    }
    _renderStage();
  }

  return {
    init,
    rematch,
    destroy,
    sendSnapshotTo,
    removePlayer,
    _debug: {
      getState: () => ({ currentNum, currentTurnIndex, gameOver, playersList, lastCalledByPlayer }),
      setDemoState: (patch) => {
        if (typeof patch.currentNum === 'number') currentNum = patch.currentNum;
        if (typeof patch.currentTurnIndex === 'number') currentTurnIndex = patch.currentTurnIndex;
        if (typeof patch.gameOver === 'boolean') gameOver = patch.gameOver;
        if (patch.lastCalledByPlayer) lastCalledByPlayer = { ...patch.lastCalledByPlayer };
        _renderStage();
      }
    }
  };
})();
if (typeof window !== 'undefined') window.Baskin31Game = Baskin31Game;
