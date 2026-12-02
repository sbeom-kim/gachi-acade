/**
 * davinci.js - 가치아케이드 다빈치 코드 (DaVinci Code)
 * 2~4인 실시간 멀티플레이 & 추론형 봇 지원 숫자 추리 보드게임
 * - 0~11 검정/흰색 타일 24장 + 조커(-) 2장 = 총 26장
 * - 오름차순 정렬 (동일 숫자는 검정이 왼쪽, 흰색이 오른쪽)
 * - P2P 호스트 권위적 동기화 & 연속 추리/스톱, 조커 위치 배치, 탈락 판정 지원
 */
const DaVinciGame = (() => {
  'use strict';

  const BOT_NICKNAMES = [
    '민준', '서연', '지훈', '하은', '도윤',
    '수빈', '현우', '예진', '주원', '유진'
  ];

  const TURN_SECONDS = 25;

  let _container = null;
  let _onResult = null;
  let _context = null;
  let _myId = 'host';
  let _isHost = false;

  let _state = {
    players: [],         // { id, name, isBot, avatarIcon, avatarColor, tiles: [], eliminated: false }
    deckBlack: [],       // 남은 검정 타일 ID 목록
    deckWhite: [],       // 남은 흰색 타일 ID 목록
    allTilesMap: {},     // id -> { id, color, num, isJoker, sortKey }
    currentTurnIdx: 0,
    phase: 'draw',       // 'draw' | 'place_joker' | 'guess' | 'continue_or_stop' | 'pick_own_reveal' | 'gameover'
    drawnTileId: null,   // 이번 턴에 뽑은 타일 ID
    lastActionMsg: '',
    winnerId: null,
    roundCount: 1
  };

  let _pendingGuessTarget = null; // { playerId, tileId }
  let _turnTimer = null;
  let _botTimer = null;
  let _endTimer = null;
  let _turnTimeLeft = TURN_SECONDS;
  let _pendingActionLock = false;

  /* ═══════════════════════════════════════════════════════════════════
     1. 덱 생성 & 정렬 유틸
     ═══════════════════════════════════════════════════════════════════ */
  function _buildTileDeck() {
    const map = {};
    const blackIds = [];
    const whiteIds = [];

    for (let n = 0; n <= 11; n++) {
      const bId = `b_${n}`;
      map[bId] = { id: bId, color: 'black', num: n, isJoker: false, sortKey: n * 2 };
      blackIds.push(bId);

      const wId = `w_${n}`;
      map[wId] = { id: wId, color: 'white', num: n, isJoker: false, sortKey: n * 2 + 1 };
      whiteIds.push(wId);
    }

    const bjId = 'b_joker';
    map[bjId] = { id: bjId, color: 'black', num: -1, isJoker: true, sortKey: -1 };
    blackIds.push(bjId);

    const wjId = 'w_joker';
    map[wjId] = { id: wjId, color: 'white', num: -1, isJoker: true, sortKey: -1 };
    whiteIds.push(wjId);

    _shuffle(blackIds);
    _shuffle(whiteIds);
    return { map, blackIds, whiteIds };
  }

  function _shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function _sortPlayerTiles(tiles, map) {
    // 조커를 제외한 일반 타일은 오름차순 정렬, 기존 조커 위치 비율 유지 또는 무작위 삽입
    const normals = tiles.filter(t => !map[t.id].isJoker);
    const jokers = tiles.filter(t => map[t.id].isJoker);

    normals.sort((a, b) => map[a.id].sortKey - map[b.id].sortKey);

    // 각 조커에 기록된 anchorSort 또는 index를 기준으로 자연스럽게 재삽입
    const result = [...normals];
    jokers.forEach(jTile => {
      const insertAt = typeof jTile.jokerPos === 'number'
        ? Math.max(0, Math.min(result.length, jTile.jokerPos))
        : Math.floor(Math.random() * (result.length + 1));
      result.splice(insertAt, 0, jTile);
    });
    // 인덱스 재동기화
    result.forEach((t, idx) => {
      if (map[t.id].isJoker) t.jokerPos = idx;
    });
    return result;
  }

  function _insertTileIntoHand(player, tileId, insertIdx) {
    const meta = _state.allTilesMap[tileId];
    if (!meta) return;

    if (meta.isJoker) {
      const pos = typeof insertIdx === 'number'
        ? Math.max(0, Math.min(player.tiles.length, insertIdx))
        : Math.floor(Math.random() * (player.tiles.length + 1));
      player.tiles.splice(pos, 0, { id: tileId, revealed: false, jokerPos: pos });
      player.tiles.forEach((t, idx) => {
        if (_state.allTilesMap[t.id].isJoker) t.jokerPos = idx;
      });
      return;
    }

    // 일반 타일 삽입 시 기존 조커들의 상대적 순서를 보존하며 오름차순 위치에 삽입
    const newTiles = [...player.tiles];
    let targetIdx = newTiles.length;
    for (let i = 0; i < newTiles.length; i++) {
      const curMeta = _state.allTilesMap[newTiles[i].id];
      if (!curMeta.isJoker && meta.sortKey < curMeta.sortKey) {
        targetIdx = i;
        break;
      }
    }
    newTiles.splice(targetIdx, 0, { id: tileId, revealed: false });
    newTiles.forEach((t, idx) => {
      if (_state.allTilesMap[t.id].isJoker) t.jokerPos = idx;
    });
    player.tiles = newTiles;
  }

  /* ═══════════════════════════════════════════════════════════════════
     2. 초기화 & 생명주기
     ═══════════════════════════════════════════════════════════════════ */
  function init(container, onResult, context) {
    _container = container;
    _onResult = onResult;
    _context = context || {};
    _myId = String(_context.myId || 'host');
    _isHost = (typeof P2P !== 'undefined' && typeof P2P.isHost === 'function')
      ? P2P.isHost()
      : !!_context.isHost;

    if (typeof P2P !== 'undefined' && typeof P2P.onMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
      P2P.onMessage(_onP2PMessage);
    }

    _pendingGuessTarget = null;
    _pendingActionLock = false;

    const rawPlayers = (_context.players && _context.players.length > 0)
      ? _context.players.slice(0, 4)
      : [{ id: _myId, name: '나', isHost: true }];

    let botNickIdx = 0;
    const shuffledNicks = _shuffle([...BOT_NICKNAMES]);

    _state.players = rawPlayers.map(p => {
      let name = p.name || '플레이어';
      if (p.isBot && (!p.name || p.name.startsWith('테스트봇') || p.name.startsWith('봇') || p.name.startsWith('Bot'))) {
        name = shuffledNicks[botNickIdx++ % shuffledNicks.length];
      }
      return {
        id: String(p.id),
        name,
        isBot: !!p.isBot,
        avatarIcon: p.avatarIcon || 'fa-solid fa-user',
        avatarColor: p.avatarColor || '#38a169',
        tiles: [],
        eliminated: false
      };
    });

    _renderShell();

    if (_isHost) {
      _setupInitialDeal();
    }
  }

  function destroy() {
    clearInterval(_turnTimer);
    clearTimeout(_botTimer);
    clearTimeout(_endTimer);
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
    }
    if (_container) _container.innerHTML = '';
  }

  function _setupInitialDeal() {
    const { map, blackIds, whiteIds } = _buildTileDeck();
    _state.allTilesMap = map;
    _state.deckBlack = blackIds;
    _state.deckWhite = whiteIds;
    _state.winnerId = null;
    _state.roundCount = 1;

    // 2~3인: 각 4장, 4인: 각 3장 배분 (가능하면 흑/백 균형 배분)
    const perPlayer = _state.players.length >= 4 ? 3 : 4;
    _state.players.forEach(p => {
      p.tiles = [];
      p.eliminated = false;
      for (let i = 0; i < perPlayer; i++) {
        const wantBlack = (i % 2 === 0 && _state.deckBlack.length > 0) || _state.deckWhite.length === 0;
        const tid = wantBlack ? _state.deckBlack.pop() : _state.deckWhite.pop();
        if (tid) {
          p.tiles.push({ id: tid, revealed: false });
        }
      }
      p.tiles = _sortPlayerTiles(p.tiles, _state.allTilesMap);
    });

    _state.currentTurnIdx = Math.floor(Math.random() * _state.players.length);
    _state.drawnTileId = null;
    _state.phase = (_getTotalDeckCount() > 0) ? 'draw' : 'guess';
    _state.lastActionMsg = `${_state.players[_state.currentTurnIdx].name} 님부터 시작합니다.`;

    if (window.Sound && typeof Sound.playHwatuDeal === 'function') {
      Sound.playHwatuDeal();
    }

    _syncAndRender();
    _startTurnTimer();
  }

  function _getTotalDeckCount() {
    return (_state.deckBlack ? _state.deckBlack.length : 0) + (_state.deckWhite ? _state.deckWhite.length : 0);
  }

  /* ═══════════════════════════════════════════════════════════════════
     3. 게임 액션 처리 (호스트 권위적 상태 전이)
     ═══════════════════════════════════════════════════════════════════ */
  function _handleAction(payload, actorId) {
    if (!_isHost || !payload || _state.phase === 'gameover') return;
    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer || String(curPlayer.id) !== String(actorId)) return;

    const act = payload.action;

    // 1. 타일 뽑기
    if (act === 'draw' && _state.phase === 'draw') {
      const color = payload.color === 'white' ? 'white' : 'black';
      let tid = null;
      if (color === 'black' && _state.deckBlack.length > 0) {
        tid = _state.deckBlack.pop();
      } else if (color === 'white' && _state.deckWhite.length > 0) {
        tid = _state.deckWhite.pop();
      } else if (_state.deckBlack.length > 0) {
        tid = _state.deckBlack.pop();
      } else if (_state.deckWhite.length > 0) {
        tid = _state.deckWhite.pop();
      }

      clearInterval(_turnTimer);
      clearTimeout(_botTimer);

      if (!tid) {
        _state.phase = 'guess';
        _state.drawnTileId = null;
        _state.lastActionMsg = `${curPlayer.name} 님이 추리를 시작합니다.`;
        _syncAndRender();
        _startTurnTimer();
        return;
      }

      _state.drawnTileId = tid;
      const meta = _state.allTilesMap[tid];
      if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();

      if (meta.isJoker) {
        if (curPlayer.isBot) {
          const randPos = Math.floor(Math.random() * (curPlayer.tiles.length + 1));
          _insertTileIntoHand(curPlayer, tid, randPos);
          _state.phase = 'guess';
          _state.lastActionMsg = `${curPlayer.name} 님이 ${meta.color === 'black' ? '검정' : '흰색'} 타일을 뽑았습니다.`;
        } else {
          // 사람이 조커를 뽑으면 내 패 어느 위치에 꽂을지 선택
          _state.phase = 'place_joker';
          _state.lastActionMsg = `${curPlayer.name} 님이 조커(-) 타일을 뽑아 위치를 고르는 중입니다.`;
        }
      } else {
        _insertTileIntoHand(curPlayer, tid);
        _state.phase = 'guess';
        _state.lastActionMsg = `${curPlayer.name} 님이 ${meta.color === 'black' ? '검정' : '흰색'} 타일을 뽑았습니다.`;
      }

      _syncAndRender();
      _startTurnTimer();
      return;
    }

    // 2. 조커 타일 위치 배치
    if (act === 'place_joker' && _state.phase === 'place_joker') {
      const idx = parseInt(payload.insertIdx, 10);
      if (isNaN(idx) || !_state.drawnTileId) return;
      clearInterval(_turnTimer);
      _insertTileIntoHand(curPlayer, _state.drawnTileId, idx);
      _state.phase = 'guess';
      _state.lastActionMsg = `${curPlayer.name} 님이 타일 배치를 마쳤습니다.`;
      if (window.Sound && typeof Sound.playStone === 'function') Sound.playStone();
      _syncAndRender();
      _startTurnTimer();
      return;
    }

    // 3. 상대방 비공개 타일 지목 추리
    if (act === 'guess' && (_state.phase === 'guess' || _state.phase === 'continue_or_stop')) {
      const targetPlayer = _state.players.find(p => String(p.id) === String(payload.targetPlayerId));
      if (!targetPlayer || targetPlayer.eliminated || String(targetPlayer.id) === String(curPlayer.id)) return;
      const targetTile = targetPlayer.tiles.find(t => t.id === payload.tileId);
      if (!targetTile || targetTile.revealed) return;

      const guessVal = payload.guessValue; // 'joker' | 0..11
      const meta = _state.allTilesMap[targetTile.id];
      const isCorrect = meta.isJoker
        ? (guessVal === 'joker' || guessVal === '-')
        : (!meta.isJoker && Number(guessVal) === meta.num);

      clearInterval(_turnTimer);
      clearTimeout(_botTimer);
      _pendingGuessTarget = null;

      if (isCorrect) {
        targetTile.revealed = true;
        const label = meta.isJoker ? '-' : String(meta.num);
        const colorKr = meta.color === 'black' ? '검정' : '흰색';

        // 해당 상대가 모든 타일을 공개했는지 검사
        if (targetPlayer.tiles.every(t => t.revealed)) {
          targetPlayer.eliminated = true;
          _state.lastActionMsg = `${curPlayer.name} 님이 ${targetPlayer.name} 님의 ${colorKr} [${label}] 타일을 적중시켜 탈락시켰습니다!`;
        } else {
          _state.lastActionMsg = `${curPlayer.name} 님이 ${targetPlayer.name} 님의 ${colorKr} [${label}] 타일을 맞혔습니다!`;
        }

        if (window.Sound && typeof Sound.playDing === 'function') {
          Sound.playDing();
        } else if (window.Sound && typeof Sound.playReady === 'function') {
          Sound.playReady();
        }

        // 생존자 확인
        const alive = _state.players.filter(p => !p.eliminated);
        if (alive.length <= 1) {
          _finishGame(alive[0] || curPlayer);
          return;
        }

        _state.phase = 'continue_or_stop';
        _syncAndRender();
        _startTurnTimer();
      } else {
        // 오답: 이번 턴 뽑은 타일 공개 (만약 덱 소진으로 못 뽑았으면 비공개 타일 중 하나 공개)
        const guessLabel = (guessVal === 'joker' || guessVal === '-') ? '-' : String(guessVal);
        let revealedNow = null;

        if (_state.drawnTileId) {
          const myDrawn = curPlayer.tiles.find(t => t.id === _state.drawnTileId);
          if (myDrawn && !myDrawn.revealed) {
            myDrawn.revealed = true;
            revealedNow = _state.allTilesMap[myDrawn.id];
          }
        }
        if (!revealedNow) {
          const hiddenMine = curPlayer.tiles.filter(t => !t.revealed);
          if (hiddenMine.length === 1) {
            hiddenMine[0].revealed = true;
            revealedNow = _state.allTilesMap[hiddenMine[0].id];
          } else if (hiddenMine.length > 1) {
            if (curPlayer.isBot) {
              const pick = hiddenMine[Math.floor(Math.random() * hiddenMine.length)];
              pick.revealed = true;
              revealedNow = _state.allTilesMap[pick.id];
            } else {
              // 덱이 비어 뽑은 패가 없던 상태라면 내가 공개할 타일 1개 선택
              _state.phase = 'pick_own_reveal';
              _state.lastActionMsg = `${curPlayer.name} 님의 추리([${guessLabel}]) 빗나감! 공개할 내 타일을 선택하세요.`;
              if (window.Sound && typeof Sound.playError === 'function') Sound.playError();
              _syncAndRender();
              _startTurnTimer();
              return;
            }
          }
        }

        if (window.Sound && typeof Sound.playError === 'function') Sound.playError();

        const revStr = revealedNow
          ? `${revealedNow.color === 'black' ? '검정' : '흰색'} [${revealedNow.isJoker ? '-' : revealedNow.num}] 공개`
          : '공개할 타일 없음';
        _state.lastActionMsg = `${curPlayer.name} 님의 추리([${guessLabel}]) 빗나감 · ${revStr}`;

        if (curPlayer.tiles.every(t => t.revealed)) {
          curPlayer.eliminated = true;
        }

        const alive = _state.players.filter(p => !p.eliminated);
        if (alive.length <= 1) {
          _finishGame(alive[0]);
          return;
        }

        _advanceTurn();
      }
      return;
    }

    // 4. 덱 소진 오답 시 내 타일 1개 선택 공개
    if (act === 'pick_own_reveal' && _state.phase === 'pick_own_reveal') {
      const tile = curPlayer.tiles.find(t => t.id === payload.tileId && !t.revealed);
      if (!tile) return;
      clearInterval(_turnTimer);
      tile.revealed = true;
      const meta = _state.allTilesMap[tile.id];
      _state.lastActionMsg = `${curPlayer.name} 님이 ${meta.color === 'black' ? '검정' : '흰색'} [${meta.isJoker ? '-' : meta.num}] 타일을 공개했습니다.`;
      if (curPlayer.tiles.every(t => t.revealed)) {
        curPlayer.eliminated = true;
      }
      const alive = _state.players.filter(p => !p.eliminated);
      if (alive.length <= 1) {
        _finishGame(alive[0]);
        return;
      }
      _advanceTurn();
      return;
    }

    // 5. 연속 추리 중단 (턴 안전 종료)
    if (act === 'stop' && _state.phase === 'continue_or_stop') {
      clearInterval(_turnTimer);
      clearTimeout(_botTimer);
      _state.lastActionMsg = `${curPlayer.name} 님이 추리를 마치고 턴을 넘겼습니다.`;
      if (window.Sound && typeof Sound.playPieceMove === 'function') Sound.playPieceMove();
      _advanceTurn();
    }
  }

  function _advanceTurn() {
    _state.drawnTileId = null;
    _state.roundCount++;
    const len = _state.players.length;
    for (let i = 1; i <= len; i++) {
      const idx = (_state.currentTurnIdx + i) % len;
      if (!_state.players[idx].eliminated) {
        _state.currentTurnIdx = idx;
        break;
      }
    }
    _state.phase = (_getTotalDeckCount() > 0) ? 'draw' : 'guess';
    _syncAndRender();
    _startTurnTimer();
  }

  function _finishGame(winner) {
    clearInterval(_turnTimer);
    clearTimeout(_botTimer);
    _state.phase = 'gameover';
    _state.winnerId = winner ? winner.id : null;
    // 종료 시 모든 타일 공개
    _state.players.forEach(p => p.tiles.forEach(t => { t.revealed = true; }));
    if (winner) {
      _state.lastActionMsg = `${winner.name} 님이 최후의 승자가 되었습니다!`;
    }

    const iWon = winner && String(winner.id) === _myId;
    if (window.Sound) {
      if (iWon && typeof Sound.playWin === 'function') Sound.playWin();
      else if (!iWon && typeof Sound.playLose === 'function') Sound.playLose();
    }

    _syncAndRender();

    if (_onResult) {
      _endTimer = setTimeout(() => {
        _onResult(!!iWon);
      }, 2400);
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     4. 턴 타이머 & 논리 추론형 AI 봇
     ═══════════════════════════════════════════════════════════════════ */
  function _startTurnTimer() {
    clearInterval(_turnTimer);
    clearTimeout(_botTimer);
    if (_state.phase === 'gameover') return;

    _turnTimeLeft = TURN_SECONDS;
    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer || curPlayer.eliminated) return;

    _updateTurnHud();

    if (curPlayer.isBot && _isHost) {
      const thinkDelay = 850 + Math.random() * 850;
      _botTimer = setTimeout(() => _executeBotStep(curPlayer), thinkDelay);
      return;
    }

    _turnTimer = setInterval(() => {
      _turnTimeLeft--;
      _updateTurnHud();
      if (_turnTimeLeft <= 0) {
        clearInterval(_turnTimer);
        if (_isHost) {
          _handleTimeoutForCurrent(curPlayer);
        } else if (String(curPlayer.id) === _myId) {
          _sendTimeoutFallback(curPlayer);
        }
      }
    }, 1000);
  }

  function _handleTimeoutForCurrent(curPlayer) {
    if (_state.phase === 'draw') {
      const color = _state.deckBlack.length > 0 ? 'black' : 'white';
      _handleAction({ action: 'draw', color }, curPlayer.id);
    } else if (_state.phase === 'place_joker') {
      _handleAction({ action: 'place_joker', insertIdx: Math.floor(curPlayer.tiles.length / 2) }, curPlayer.id);
    } else if (_state.phase === 'continue_or_stop') {
      _handleAction({ action: 'stop' }, curPlayer.id);
    } else if (_state.phase === 'pick_own_reveal') {
      const hidden = curPlayer.tiles.find(t => !t.revealed);
      if (hidden) _handleAction({ action: 'pick_own_reveal', tileId: hidden.id }, curPlayer.id);
    } else if (_state.phase === 'guess') {
      const move = _computeLogicalGuess(curPlayer);
      if (move) _handleAction({ action: 'guess', ...move }, curPlayer.id);
    }
  }

  function _sendTimeoutFallback(curPlayer) {
    if (_state.phase === 'draw') {
      const color = _state.deckBlack.length > 0 ? 'black' : 'white';
      _sendAction({ action: 'draw', color });
    } else if (_state.phase === 'place_joker') {
      _sendAction({ action: 'place_joker', insertIdx: Math.floor(curPlayer.tiles.length / 2) });
    } else if (_state.phase === 'continue_or_stop') {
      _sendAction({ action: 'stop' });
    } else if (_state.phase === 'pick_own_reveal') {
      const hidden = curPlayer.tiles.find(t => !t.revealed);
      if (hidden) _sendAction({ action: 'pick_own_reveal', tileId: hidden.id });
    } else if (_state.phase === 'guess') {
      const targets = _state.players.filter(p => !p.eliminated && String(p.id) !== _myId);
      for (const tp of targets) {
        const ht = tp.tiles.find(t => !t.revealed);
        if (ht) {
          _sendAction({ action: 'guess', targetPlayerId: tp.id, tileId: ht.id, guessValue: 5 });
          break;
        }
      }
    }
  }

  function _executeBotStep(bot) {
    if (_state.phase === 'gameover') return;
    if (_state.phase === 'draw') {
      let color = 'black';
      if (_state.deckBlack.length === 0) color = 'white';
      else if (_state.deckWhite.length === 0) color = 'black';
      else color = Math.random() < 0.5 ? 'black' : 'white';
      _handleAction({ action: 'draw', color }, bot.id);
      return;
    }

    if (_state.phase === 'continue_or_stop') {
      // 확실한 후보(1~2개)가 보이면 계속 추리, 아니면 안전하게 멈춤
      const best = _computeLogicalGuess(bot);
      const shouldContinue = best && (best.candidateCount <= 2 || (best.candidateCount <= 3 && Math.random() < 0.45));
      if (shouldContinue) {
        _handleAction({ action: 'guess', targetPlayerId: best.targetPlayerId, tileId: best.tileId, guessValue: best.guessValue }, bot.id);
      } else {
        _handleAction({ action: 'stop' }, bot.id);
      }
      return;
    }

    if (_state.phase === 'guess') {
      const move = _computeLogicalGuess(bot);
      if (move) {
        _handleAction({ action: 'guess', targetPlayerId: move.targetPlayerId, tileId: move.tileId, guessValue: move.guessValue }, bot.id);
      }
    }
  }

  // 공개된 타일 + 봇 자신의 손패 + 좌/우 순서 제약을 분석해 후보 숫자를 좁히는 추론 함수
  function _computeLogicalGuess(actor) {
    const knownIds = new Set();
    actor.tiles.forEach(t => knownIds.add(t.id));
    _state.players.forEach(p => {
      p.tiles.forEach(t => {
        if (t.revealed) knownIds.add(t.id);
      });
    });

    const opponents = _state.players.filter(p => !p.eliminated && String(p.id) !== String(actor.id));
    let bestOption = null;

    opponents.forEach(opp => {
      opp.tiles.forEach((tile, idx) => {
        if (tile.revealed) return;
        const meta = _state.allTilesMap[tile.id];

        // 좌측에서 가장 가까운 공개 일반 타일 & 중간 미공개 개수 파악
        let minSort = -1;
        let leftUnknownSteps = 0;
        for (let l = idx - 1; l >= 0; l--) {
          const lt = opp.tiles[l];
          const lm = _state.allTilesMap[lt.id];
          if (lt.revealed && !lm.isJoker) {
            minSort = lm.sortKey;
            break;
          }
          leftUnknownSteps++;
        }

        // 우측에서 가장 가까운 공개 일반 타일 파악
        let maxSort = 24;
        for (let r = idx + 1; r < opp.tiles.length; r++) {
          const rt = opp.tiles[r];
          const rm = _state.allTilesMap[rt.id];
          if (rt.revealed && !rm.isJoker) {
            maxSort = rm.sortKey;
            break;
          }
        }

        const candidates = [];
        for (let n = 0; n <= 11; n++) {
          const tid = `${meta.color === 'black' ? 'b' : 'w'}_${n}`;
          if (knownIds.has(tid)) continue;
          const sk = _state.allTilesMap[tid].sortKey;
          if (sk > minSort && sk < maxSort) {
            candidates.push(n);
          }
        }

        // 조커 후보도 아직 미공개면 소폭 추가 가능
        const jokerId = `${meta.color === 'black' ? 'b' : 'w'}_joker`;
        if (!knownIds.has(jokerId) && candidates.length === 0) {
          candidates.push('joker');
        }

        const pool = candidates.length > 0 ? candidates : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
        // 좌우 간격(leftUnknownSteps)에 맞는 자연스러운 위치의 후보 선택
        const pickIdx = Math.min(pool.length - 1, Math.floor(Math.random() * Math.min(pool.length, leftUnknownSteps + 2)));
        const chosen = pool[pickIdx];

        if (!bestOption || pool.length < bestOption.candidateCount || (pool.length === bestOption.candidateCount && Math.random() < 0.4)) {
          bestOption = {
            targetPlayerId: opp.id,
            tileId: tile.id,
            guessValue: chosen,
            candidateCount: pool.length
          };
        }
      });
    });

    return bestOption;
  }

  /* ═══════════════════════════════════════════════════════════════════
     5. UI 렌더링
     ═══════════════════════════════════════════════════════════════════ */
  function _renderShell() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="davinci-wrap">
        <!-- 상단 통일 HUD 바 -->
        <div class="davinci-hud-bar game-hud-bar">
          <div class="turn-indicator" id="dv-turn-indicator">
            <span class="turn-label" id="dv-turn-label">
              <i class="fa-solid fa-key"></i>
              <span id="dv-turn-text">준비 중...</span>
            </span>
          </div>
          <div class="game-hud-group">
            <span class="game-hud-pill is-neutral" id="dv-deck-pill">남은 타일: 0</span>
            <span class="game-hud-pill is-accent" id="dv-stage-pill">대기</span>
            <button type="button" class="btn-hud-action" id="btn-dv-rules">
              <i class="fa-solid fa-book-open"></i> <span>규칙</span>
            </button>
          </div>
        </div>

        <!-- 메인 테이블 -->
        <div class="davinci-board card">
          <div class="dv-opponents-grid" id="dv-opponents-grid"></div>

          <div class="dv-center-bar" id="dv-center-bar">
            <div class="dv-log-banner" id="dv-log-banner">타일을 확인하는 중입니다...</div>
            <div class="dv-action-strip" id="dv-action-strip"></div>
          </div>

          <div class="dv-my-rack-card" id="dv-my-rack-card">
            <div class="dv-my-rack-header">
              <span class="dv-my-rack-title"><i class="fa-solid fa-shield-halved"></i> 내 타일 (오름차순 정렬 · 동수는 검정 우선)</span>
              <span class="dv-my-rack-status" id="dv-my-rack-status"></span>
            </div>
            <div class="dv-my-tiles-row" id="dv-my-tiles-row"></div>
          </div>
        </div>

        <!-- 숫자 선택 키패드 팝업 -->
        <div class="dv-guess-modal hidden" id="dv-guess-modal">
          <div class="dv-guess-card card">
            <div class="dv-guess-header">
              <span id="dv-guess-target-title">타일 숫자 선택</span>
              <button type="button" class="btn-icon sm" id="btn-close-dv-guess"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="dv-keypad-grid" id="dv-keypad-grid"></div>
          </div>
        </div>

        <!-- 규칙 안내 모달 -->
        <div class="dv-rules-modal hidden" id="dv-rules-modal">
          <div class="dv-rules-content card">
            <div class="dv-guess-header">
              <span><i class="fa-solid fa-key" style="color:var(--green);"></i> 다빈치 코드 규칙</span>
              <button type="button" class="btn-icon sm" id="btn-close-dv-rules"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="dv-rules-body">
              <p><strong>1. 타일 정렬</strong>: 모든 타일은 왼쪽부터 오른쪽으로 <strong>작은 수 → 큰 수</strong> 순서로 놓입니다. 같은 숫자라면 <strong>검정이 왼쪽, 흰색이 오른쪽</strong>입니다.</p>
              <p><strong>2. 조커(-)</strong>: 조커 타일은 원하는 위치 아무 곳에나 배치할 수 있으므로 순서 추리에 주의하세요.</p>
              <p><strong>3. 턴 진행</strong>: 내 턴마다 덱에서 타일을 1장 뽑은 뒤 상대방의 비공개 타일을 지목해 숫자를 맞힙니다.</p>
              <p><strong>4. 적중 vs 실패</strong>: 맞히면 계속 추리하거나 안전하게 턴을 마칠 수 있습니다. 틀리면 <strong>방금 뽑은 내 타일이 공개</strong>됩니다.</p>
              <p><strong>5. 승리 조건</strong>: 상대방의 모든 타일을 공개시키면 탈락! 최후까지 타일이 남은 플레이어가 승리합니다.</p>
            </div>
          </div>
        </div>
      </div>
    `;

    // 키패드 버튼 생성 (0 ~ 11, -)
    const keypad = document.getElementById('dv-keypad-grid');
    if (keypad) {
      const items = [...Array(12).keys(), 'joker'];
      keypad.innerHTML = items.map(v => `
        <button type="button" class="dv-key-btn ${v === 'joker' ? 'is-joker' : ''}" data-val="${v}">
          ${v === 'joker' ? '-' : v}
        </button>
      `).join('');

      keypad.querySelectorAll('.dv-key-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          if (!_pendingGuessTarget || _pendingActionLock) return;
          const valRaw = btn.dataset.val;
          const guessValue = valRaw === 'joker' ? 'joker' : Number(valRaw);
          const payload = {
            action: 'guess',
            targetPlayerId: _pendingGuessTarget.playerId,
            tileId: _pendingGuessTarget.tileId,
            guessValue
          };
          _closeGuessModal();
          _dispatchAction(payload);
        });
      });
    }

    const closeGuess = document.getElementById('btn-close-dv-guess');
    const guessModal = document.getElementById('dv-guess-modal');
    if (closeGuess && guessModal) {
      closeGuess.addEventListener('click', _closeGuessModal);
      guessModal.addEventListener('click', (e) => {
        if (e.target === guessModal) _closeGuessModal();
      });
    }

    const rulesBtn = document.getElementById('btn-dv-rules');
    const rulesModal = document.getElementById('dv-rules-modal');
    const closeRules = document.getElementById('btn-close-dv-rules');
    if (rulesBtn && rulesModal) {
      rulesBtn.addEventListener('click', () => rulesModal.classList.remove('hidden'));
      rulesModal.addEventListener('click', (e) => {
        if (e.target === rulesModal) rulesModal.classList.add('hidden');
      });
    }
    if (closeRules && rulesModal) {
      closeRules.addEventListener('click', () => rulesModal.classList.add('hidden'));
    }
  }

  function _openGuessModal(targetPlayer, tile) {
    const modal = document.getElementById('dv-guess-modal');
    const title = document.getElementById('dv-guess-target-title');
    if (!modal || !title) return;
    const meta = _state.allTilesMap[tile.id];
    const colorText = meta.color === 'black' ? '검정' : '흰색';
    _pendingGuessTarget = { playerId: targetPlayer.id, tileId: tile.id };
    title.textContent = `${targetPlayer.name} · ${colorText} 타일 추리`;
    modal.classList.remove('hidden');
  }

  function _closeGuessModal() {
    _pendingGuessTarget = null;
    const modal = document.getElementById('dv-guess-modal');
    if (modal) modal.classList.add('hidden');
  }

  function _dispatchAction(payload) {
    if (_isHost) {
      _handleAction(payload, _myId);
    } else if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      _pendingActionLock = true;
      _renderActionStrip();
      P2P.send({
        type: 'davinci_action',
        playerId: _myId,
        payload
      });
    }
  }

  function _syncAndRender() {
    if (!_container) return;

    const curPlayer = _state.players[_state.currentTurnIdx];
    const isMyTurn = !_pendingActionLock && _state.phase !== 'gameover' && curPlayer && String(curPlayer.id) === _myId;

    // 1. 상대방 랙
    const oppsGrid = document.getElementById('dv-opponents-grid');
    if (oppsGrid) {
      const opps = _state.players.filter(p => String(p.id) !== _myId);
      const canClickTarget = isMyTurn && (_state.phase === 'guess' || _state.phase === 'continue_or_stop');

      oppsGrid.innerHTML = opps.map(opp => {
        const isTurn = curPlayer && String(curPlayer.id) === String(opp.id) && _state.phase !== 'gameover';
        const isWin = _state.winnerId && String(_state.winnerId) === String(opp.id);
        const tilesHtml = opp.tiles.map(t => {
          const meta = _state.allTilesMap[t.id];
          const isOpen = !!t.revealed || _state.phase === 'gameover';
          const numStr = isOpen ? (meta.isJoker ? '-' : String(meta.num)) : '';
          const clickable = !t.revealed && canClickTarget && !opp.eliminated;
          const isNew = _state.drawnTileId === t.id && !t.revealed;
          return `
            <button type="button"
              class="dv-tile is-${meta.color} ${isOpen ? 'is-revealed' : 'is-hidden'} ${clickable ? 'is-targetable' : ''}"
              data-pid="${_escapeHtml(opp.id)}"
              data-tid="${_escapeHtml(t.id)}"
              ${clickable ? '' : 'disabled'}>
              <span class="dv-tile-num">${numStr || '?'}</span>
              ${isNew ? '<span class="dv-tile-tag">NEW</span>' : ''}
            </button>
          `;
        }).join('');

        return `
          <div class="dv-opp-card ${isTurn ? 'is-turn' : ''} ${opp.eliminated ? 'is-out' : ''} ${isWin ? 'is-win' : ''}">
            <div class="dv-opp-head">
              <span class="dv-opp-name">${_escapeHtml(opp.name)}</span>
              ${opp.eliminated
                ? '<span class="dv-state-chip is-out">탈락</span>'
                : isWin
                  ? '<span class="dv-state-chip is-win">승리</span>'
                  : isTurn
                    ? '<span class="dv-state-chip is-turn">차례</span>'
                    : ''}
            </div>
            <div class="dv-tiles-row">${tilesHtml}</div>
          </div>
        `;
      }).join('');

      oppsGrid.querySelectorAll('.dv-tile.is-targetable').forEach(btn => {
        btn.addEventListener('click', () => {
          const opp = _state.players.find(p => String(p.id) === btn.dataset.pid);
          const tile = opp && opp.tiles.find(t => t.id === btn.dataset.tid);
          if (opp && tile && !tile.revealed) {
            _openGuessModal(opp, tile);
          }
        });
      });
    }

    // 2. 중앙 로그 & 액션 바
    const logBanner = document.getElementById('dv-log-banner');
    if (logBanner) {
      logBanner.textContent = _state.lastActionMsg || '';
    }
    _renderActionStrip();

    // 3. 내 타일 랙
    const me = _state.players.find(p => String(p.id) === _myId) || _state.players[0];
    const myRow = document.getElementById('dv-my-tiles-row');
    const myStatus = document.getElementById('dv-my-rack-status');
    if (me && myRow) {
      const canPickOwn = isMyTurn && _state.phase === 'pick_own_reveal';

      if (myStatus) {
        if (me.eliminated) myStatus.textContent = '탈락함';
        else if (_state.winnerId === me.id) myStatus.textContent = '최종 승리';
        else {
          const hiddenCnt = me.tiles.filter(t => !t.revealed).length;
          myStatus.textContent = `생존 타일 ${hiddenCnt}개`;
        }
      }

      if (isMyTurn && _state.phase === 'place_joker') {
        const jMeta = _state.allTilesMap[_state.drawnTileId];
        let html = `<button type="button" class="dv-joker-slot-btn" data-pos="0"><i class="fa-solid fa-arrow-down"></i></button>`;
        me.tiles.forEach((t, idx) => {
          const m = _state.allTilesMap[t.id];
          html += `
            <div class="dv-tile is-mine is-${m.color} ${t.revealed ? 'is-revealed' : ''}">
              <span class="dv-tile-num">${m.isJoker ? '-' : m.num}</span>
              ${t.revealed ? '<span class="dv-tile-tag is-open">공개</span>' : ''}
            </div>
            <button type="button" class="dv-joker-slot-btn" data-pos="${idx + 1}"><i class="fa-solid fa-arrow-down"></i></button>
          `;
        });
        myRow.innerHTML = html;
        myRow.querySelectorAll('.dv-joker-slot-btn').forEach(slotBtn => {
          slotBtn.addEventListener('click', () => {
            _dispatchAction({ action: 'place_joker', insertIdx: Number(slotBtn.dataset.pos) });
          });
        });
      } else {
        myRow.innerHTML = me.tiles.map(t => {
          const m = _state.allTilesMap[t.id];
          const isNew = _state.drawnTileId === t.id;
          const clickable = canPickOwn && !t.revealed;
          return `
            <div class="dv-tile is-mine is-${m.color} ${t.revealed ? 'is-revealed' : ''} ${clickable ? 'is-targetable' : ''}" data-tid="${_escapeHtml(t.id)}">
              <span class="dv-tile-num">${m.isJoker ? '-' : m.num}</span>
              ${t.revealed ? '<span class="dv-tile-tag is-open">공개</span>' : (isNew ? '<span class="dv-tile-tag">NEW</span>' : '')}
            </div>
          `;
        }).join('');

        if (canPickOwn) {
          myRow.querySelectorAll('.dv-tile.is-targetable').forEach(el => {
            el.addEventListener('click', () => {
              _dispatchAction({ action: 'pick_own_reveal', tileId: el.dataset.tid });
            });
          });
        }
      }
    }

    _updateTurnHud();

    if (_isHost && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({ type: 'davinci_sync', state: _state });
    }
  }

  function _renderActionStrip() {
    const strip = document.getElementById('dv-action-strip');
    if (!strip) return;

    const curPlayer = _state.players[_state.currentTurnIdx];
    const isMyTurn = !_pendingActionLock && _state.phase !== 'gameover' && curPlayer && String(curPlayer.id) === _myId;

    if (!isMyTurn) {
      strip.innerHTML = '';
      return;
    }

    if (_state.phase === 'draw') {
      const bCnt = _state.deckBlack.length;
      const wCnt = _state.deckWhite.length;
      strip.innerHTML = `
        <button type="button" class="dv-act-btn is-black" id="btn-dv-draw-black" ${bCnt <= 0 ? 'disabled' : ''}>
          검정 타일 뽑기 (${bCnt})
        </button>
        <button type="button" class="dv-act-btn is-white" id="btn-dv-draw-white" ${wCnt <= 0 ? 'disabled' : ''}>
          흰색 타일 뽑기 (${wCnt})
        </button>
      `;
      const bBtn = document.getElementById('btn-dv-draw-black');
      const wBtn = document.getElementById('btn-dv-draw-white');
      if (bBtn) bBtn.addEventListener('click', () => _dispatchAction({ action: 'draw', color: 'black' }));
      if (wBtn) wBtn.addEventListener('click', () => _dispatchAction({ action: 'draw', color: 'white' }));
    } else if (_state.phase === 'place_joker') {
      strip.innerHTML = `<span class="dv-prompt-pill"><i class="fa-solid fa-arrows-left-right"></i> 아래 화살표를 눌러 조커(-) 타일 위치를 선택하세요</span>`;
    } else if (_state.phase === 'guess') {
      strip.innerHTML = `<span class="dv-prompt-pill"><i class="fa-solid fa-crosshairs"></i> 상대방의 물음표(?) 타일을 클릭해 숫자를 추리하세요</span>`;
    } else if (_state.phase === 'continue_or_stop') {
      strip.innerHTML = `
        <span class="dv-prompt-pill is-hit">적중!</span>
        <button type="button" class="dv-act-btn is-stop" id="btn-dv-stop-turn">
          <i class="fa-solid fa-hand"></i> 안전하게 턴 넘기기
        </button>
      `;
      const sBtn = document.getElementById('btn-dv-stop-turn');
      if (sBtn) sBtn.addEventListener('click', () => _dispatchAction({ action: 'stop' }));
    } else if (_state.phase === 'pick_own_reveal') {
      strip.innerHTML = `<span class="dv-prompt-pill is-warn">오답! 아래 내 비공개 타일 중 공개할 1개를 선택하세요</span>`;
    } else {
      strip.innerHTML = '';
    }
  }

  function _updateTurnHud() {
    const turnLabel = document.getElementById('dv-turn-label');
    const turnText = document.getElementById('dv-turn-text');
    const deckPill = document.getElementById('dv-deck-pill');
    const stagePill = document.getElementById('dv-stage-pill');

    if (deckPill) {
      deckPill.textContent = `덱: 검정 ${_state.deckBlack.length} · 흰색 ${_state.deckWhite.length}`;
    }

    const stageLabels = {
      draw: '타일 뽑기',
      place_joker: '조커 배치',
      guess: '숫자 추리',
      continue_or_stop: '연속 추리 / 종료',
      pick_own_reveal: '내 패 공개',
      gameover: '게임 종료'
    };
    if (stagePill) {
      stagePill.textContent = stageLabels[_state.phase] || '진행 중';
    }

    if (!turnText) return;
    if (_state.phase === 'gameover') {
      if (turnLabel) turnLabel.className = 'turn-label';
      const w = _state.players.find(p => String(p.id) === String(_state.winnerId));
      turnText.textContent = w ? `${w.name} 님 승리` : '게임 종료';
      return;
    }

    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer) return;
    const isMine = String(curPlayer.id) === _myId;
    if (turnLabel) turnLabel.className = 'turn-label ' + (isMine ? 'my-turn' : 'opp-turn');
    turnText.textContent = isMine ? `내 턴 (${_turnTimeLeft}초)` : `${curPlayer.name} 님 (${_turnTimeLeft}초)`;
  }

  /* ═══════════════════════════════════════════════════════════════════
     6. P2P 메시지 & 스냅샷 & 중도 이탈 처리
     ═══════════════════════════════════════════════════════════════════ */
  function _onP2PMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;
    if (data.type === 'davinci_action') {
      if (_isHost && data.payload) {
        _handleAction(data.payload, data.playerId || senderId);
      }
    } else if (data.type === 'davinci_sync') {
      if (!_isHost && data.state) {
        _state = data.state;
        _pendingActionLock = false;
        _closeGuessModal();
        _syncAndRender();
      }
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (!_isHost) return;
    if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({ type: 'davinci_sync', state: _state }, targetPeerId);
    }
  }

  function removePlayer(playerId) {
    if (_state.phase === 'gameover') return;
    const idx = _state.players.findIndex(p => String(p.id) === String(playerId));
    if (idx === -1) return;
    const leaver = _state.players[idx];
    leaver.eliminated = true;
    leaver.tiles.forEach(t => { t.revealed = true; });
    _state.lastActionMsg = `${leaver.name} 님이 퇴장했습니다.`;

    if (_isHost) {
      const alive = _state.players.filter(p => !p.eliminated);
      if (alive.length <= 1) {
        _finishGame(alive[0]);
        return;
      }
      if (idx === _state.currentTurnIdx) {
        clearInterval(_turnTimer);
        clearTimeout(_botTimer);
        _advanceTurn();
      } else {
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
