/**
 * codebreaker.js - 가치아케이드 코드 브레이커 (Code Breaker)
 * 2~4인 실시간 멀티플레이 & 논리 추론 봇 지원 숫자 타일 추리 게임
 * - 0~11 검정/흰색 타일 24장 + 와일드(-) 타일 2장 = 총 26장
 * - 오름차순 정렬 (동일 숫자는 검정이 왼쪽, 흰색이 오른쪽)
 * - 와일드(-) 타일 뽑기·배치 과정이 상대에게 노출되지 않도록 비공개 처리
 */
const CodeBreakerGame = (() => {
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
    drawnPendingColor: null, // place_joker 중 상대 화면 비공개 임시 표기용 색('black'|'white')
    lastActionMsg: '',
    winnerId: null,
    roundCount: 1,
    eventSeq: 0,         // UI 애니메이션 중복 재생 방지용 증가 시퀀스
    lastEvent: null,     // { seq, type: 'deal'|'draw'|'place_joker'|'guess'|'reveal_self'|'stop', ... }
    turnTimerSeq: 0,     // 호스트-게스트 턴 타이머 리셋 동기화 시퀀스
    turnRemainingSec: TURN_SECONDS
  };

  let _pendingGuessTarget = null; // { playerId, tileId }
  let _turnTimer = null;
  let _botTimer = null;
  let _endTimer = null;
  let _endResultScheduled = false;
  let _turnTimeLeft = TURN_SECONDS;
  let _turnDeadlineMs = 0;
  let _lastSyncedTimerSeq = -1;
  let _lastWarnSec = -1;
  let _pendingActionLock = false;
  let _playedEventSeq = 0;
  let _lastReportedTurnId = null;
  let _lastNotifiedTurnKey = '';
  let _turnChimeTimer = null;
  let _resizeTimer = null;
  let _resizeObserver = null;
  let _isDevMode = false;

  function _toggleHostMobileLayoutClass(active) {
    if (typeof document === 'undefined') return;
    const layout = document.querySelector('.game-main-layout');
    if (layout) layout.classList.toggle('codebreaker-layout-mode', !!active);
  }

  function _bumpTurnTimerFields(sec = TURN_SECONDS) {
    _state.turnTimerSeq = (_state.turnTimerSeq || 0) + 1;
    _state.turnRemainingSec = sec;
  }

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
    const normals = tiles.filter(t => !map[t.id].isJoker);
    const jokers = tiles.filter(t => map[t.id].isJoker);

    normals.sort((a, b) => map[a.id].sortKey - map[b.id].sortKey);

    const result = [...normals];
    jokers.forEach(jTile => {
      const insertAt = typeof jTile.jokerPos === 'number'
        ? Math.max(0, Math.min(result.length, jTile.jokerPos))
        : Math.floor(Math.random() * (result.length + 1));
      result.splice(insertAt, 0, jTile);
    });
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
    _isDevMode = !!_context.isDevMode;
    _isHost = _isDevMode || !!_context.isHost || (typeof P2P !== 'undefined' && typeof P2P.isHost === 'function' && P2P.isHost());

    if (typeof P2P !== 'undefined' && typeof P2P.onMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
      P2P.onMessage(_onP2PMessage);
    }

    _pendingGuessTarget = null;
    _pendingActionLock = false;
    _playedEventSeq = 0;
    _lastReportedTurnId = null;
    _lastNotifiedTurnKey = '';
    _lastSyncedTimerSeq = -1;
    _lastWarnSec = -1;
    _lastWarnSec = -1;
    _turnDeadlineMs = 0;
    clearTimeout(_endTimer);
    clearTimeout(_turnChimeTimer);
    clearTimeout(_resizeTimer);
    _endResultScheduled = false;
    _toggleHostMobileLayoutClass(true);

    const rawPlayers = (_context.players && _context.players.length > 0)
      ? _context.players.slice(0, 4)
      : [{ id: _myId, name: '나', isHost: true }];

    let botNickIdx = 0;
    const shuffledNicks = _shuffle([...BOT_NICKNAMES]);

    _state.players = rawPlayers.map(p => {
      let name = p.name || '플레이어';
      if (!_isDevMode && p.isBot && (!p.name || p.name.startsWith('테스트봇') || p.name.startsWith('봇') || p.name.startsWith('Bot'))) {
        name = shuffledNicks[botNickIdx++ % shuffledNicks.length];
      }
      return {
        id: String(p.id),
        name,
        isBot: _isDevMode ? false : !!p.isBot,
        avatarIcon: p.avatarIcon || 'fa-solid fa-user',
        avatarColor: p.avatarColor || '#38a169',
        profileCard: p.profileCard || 'default',
        avatarFrame: p.avatarFrame || 'default',
        tiles: [],
        eliminated: false
      };
    });

    _renderShell();
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.removeEventListener('resize', _onWindowResize);
      window.addEventListener('resize', _onWindowResize);
    }

    if (_isHost) {
      _setupInitialDeal();
    }
  }

  function destroy() {
    clearInterval(_turnTimer);
    clearTimeout(_botTimer);
    clearTimeout(_endTimer);
    clearTimeout(_endTimer);
    clearTimeout(_turnChimeTimer);
    clearTimeout(_resizeTimer);
    _endResultScheduled = false;
    if (_resizeObserver) {
      try { _resizeObserver.disconnect(); } catch (_) {}
      _resizeObserver = null;
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('resize', _onWindowResize);
    }
    _toggleHostMobileLayoutClass(false);
    _pendingGuessTarget = null;
    _playedEventSeq = 0;
    _lastReportedTurnId = null;
    _lastNotifiedTurnKey = '';
    _lastSyncedTimerSeq = -1;
    _lastWarnSec = -1;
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
    _state.drawnPendingColor = null;
    _state.phase = (_getTotalDeckCount() > 0) ? 'draw' : 'guess';
    _state.lastActionMsg = `${_state.players[_state.currentTurnIdx].name} 님부터 시작합니다.`;
    _state.eventSeq = (_state.eventSeq || 0) + 1;
    _state.lastEvent = { seq: _state.eventSeq, type: 'deal' };
    _bumpTurnTimerFields(TURN_SECONDS);

    _syncAndRender();
    _startTurnTimer(TURN_SECONDS);
  }

  function _getTotalDeckCount() {
    return (_state.deckBlack ? _state.deckBlack.length : 0) + (_state.deckWhite ? _state.deckWhite.length : 0);
  }

  /* ═══════════════════════════════════════════════════════════════════
     3. 게임 액션 처리 (호스트 권위적 상태 전이 · 조커 스포일러 완전 차단)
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

      if (!tid) {
        clearInterval(_turnTimer);
        clearTimeout(_botTimer);
        _state.phase = 'guess';
        _state.drawnTileId = null;
        _state.drawnPendingColor = null;
        _state.lastActionMsg = `${curPlayer.name} 님이 추리를 시작합니다.`;
        _bumpTurnTimerFields(TURN_SECONDS);
        _syncAndRender();
        _startTurnTimer(TURN_SECONDS);
        return;
      }

      _state.drawnTileId = tid;
      const meta = _state.allTilesMap[tid];
      const colorKr = meta.color === 'black' ? '검정' : '흰색';

      if (meta.isJoker) {
        if (!_isDevMode && curPlayer.isBot) {
          clearInterval(_turnTimer);
          clearTimeout(_botTimer);
          if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();
          _state.lastActionMsg = `${curPlayer.name} 님이 ${colorKr} 타일을 뽑았습니다.`;
          const randPos = Math.floor(Math.random() * (curPlayer.tiles.length + 1));
          _insertTileIntoHand(curPlayer, tid, randPos);
          _state.drawnPendingColor = null;
          _state.phase = 'guess';
          _state.eventSeq = (_state.eventSeq || 0) + 1;
          _state.lastEvent = { seq: _state.eventSeq, type: 'draw', playerId: curPlayer.id, tileId: tid };
        } else {
          // 상대 화면에서는 조커를 뽑은 사실(단계·덱 수·로그·사운드·타이머)이 전혀 드러나지 않도록
          // 배치 완료 시점까지 대기 상태를 유지하고, 배치 완료 후 일반 뽑기와 동일하게 1회 반영
          if ((_isDevMode || String(curPlayer.id) === _myId) && window.Sound && typeof Sound.playClick === 'function') {
            Sound.playClick();
          }
          _state.drawnPendingColor = meta.color;
          _state.phase = 'place_joker';
          _syncAndRender();
          return;
        }
      } else {
        clearInterval(_turnTimer);
        clearTimeout(_botTimer);
        if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();
        _state.lastActionMsg = `${curPlayer.name} 님이 ${colorKr} 타일을 뽑았습니다.`;
        _state.drawnPendingColor = null;
        _insertTileIntoHand(curPlayer, tid);
        _state.phase = 'guess';
        _state.eventSeq = (_state.eventSeq || 0) + 1;
        _state.lastEvent = { seq: _state.eventSeq, type: 'draw', playerId: curPlayer.id, tileId: tid };
      }

      _bumpTurnTimerFields(TURN_SECONDS);
      _syncAndRender();
      _startTurnTimer(TURN_SECONDS);
      return;
    }

    // 2. 와일드(-) 타일 위치 배치 (완료 시 일반 타일 뽑기와 완전히 동일한 이벤트로 1회 노출)
    if (act === 'place_joker' && _state.phase === 'place_joker') {
      const idx = parseInt(payload.insertIdx, 10);
      if (isNaN(idx) || !_state.drawnTileId) return;
      clearInterval(_turnTimer);
      clearTimeout(_botTimer);
      const placedMeta = _state.allTilesMap[_state.drawnTileId];
      const colorKr = (placedMeta && placedMeta.color === 'white') ? '흰색' : '검정';
      _insertTileIntoHand(curPlayer, _state.drawnTileId, idx);
      _state.drawnPendingColor = null;
      _state.phase = 'guess';
      _state.lastActionMsg = `${curPlayer.name} 님이 ${colorKr} 타일을 뽑았습니다.`;
      _state.eventSeq = (_state.eventSeq || 0) + 1;
      _state.lastEvent = { seq: _state.eventSeq, type: 'draw', playerId: curPlayer.id, tileId: _state.drawnTileId };
      if ((_isDevMode || String(curPlayer.id) === _myId) && window.Sound && typeof Sound.playStone === 'function') {
        Sound.playStone();
      }
      _bumpTurnTimerFields(TURN_SECONDS);
      _syncAndRender();
      _startTurnTimer(TURN_SECONDS);
      return;
    }

    // 3. 상대방 비공개 타일 지목 추리 (마스킹된 불투명 ID hidden_<pid>_<idx>도 안전 해석)
    if (act === 'guess' && (_state.phase === 'guess' || _state.phase === 'continue_or_stop')) {
      const targetPlayer = _state.players.find(p => String(p.id) === String(payload.targetPlayerId));
      if (!targetPlayer || targetPlayer.eliminated || String(targetPlayer.id) === String(curPlayer.id)) return;
      let targetTile = targetPlayer.tiles.find(t => t.id === payload.tileId);
      if (!targetTile && typeof payload.tileId === 'string') {
        const prefix = `hidden_${targetPlayer.id}_`;
        if (payload.tileId.startsWith(prefix)) {
          const slotIdx = parseInt(payload.tileId.slice(prefix.length), 10);
          if (Number.isInteger(slotIdx) && slotIdx >= 0 && slotIdx < targetPlayer.tiles.length) {
            targetTile = targetPlayer.tiles[slotIdx];
          }
        }
      }
      if (!targetTile || targetTile.revealed) return;

      const guessVal = payload.guessValue;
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

        if (targetPlayer.tiles.every(t => t.revealed)) {
          targetPlayer.eliminated = true;
          _state.lastActionMsg = `${curPlayer.name} 님이 ${targetPlayer.name} 님의 ${colorKr} 타일을 [${label}]로 지목해 적중 · 탈락!`;
        } else {
          _state.lastActionMsg = `${curPlayer.name} 님이 ${targetPlayer.name} 님의 ${colorKr} 타일을 [${label}]로 지목해 적중!`;
        }

        _state.eventSeq = (_state.eventSeq || 0) + 1;
        _state.lastEvent = {
          seq: _state.eventSeq,
          type: 'guess',
          actorId: curPlayer.id,
          actorName: curPlayer.name,
          targetPlayerId: targetPlayer.id,
          targetColor: meta.color,
          tileId: targetTile.id,
          guessLabel: label,
          correct: true,
          revealedSelfTileId: null
        };

        if (window.Sound && typeof Sound.playDing === 'function') {
          Sound.playDing();
        } else if (window.Sound && typeof Sound.playReady === 'function') {
          Sound.playReady();
        }

        const alive = _state.players.filter(p => !p.eliminated);
        if (alive.length <= 1) {
          _finishGame(alive[0] || curPlayer);
          return;
        }

        _state.phase = 'continue_or_stop';
        _bumpTurnTimerFields(TURN_SECONDS);
        _syncAndRender();
        _startTurnTimer(TURN_SECONDS);
      } else {
        const guessLabel = (guessVal === 'joker' || guessVal === '-') ? '-' : String(guessVal);
        const targetColorKr = meta.color === 'black' ? '검정' : '흰색';
        let revealedNow = null;
        let revealedTileObj = null;

        if (_state.drawnTileId) {
          const myDrawn = curPlayer.tiles.find(t => t.id === _state.drawnTileId);
          if (myDrawn && !myDrawn.revealed) {
            myDrawn.revealed = true;
            revealedTileObj = myDrawn;
            revealedNow = _state.allTilesMap[myDrawn.id];
          }
        }
        if (!revealedNow) {
          const hiddenMine = curPlayer.tiles.filter(t => !t.revealed);
          if (hiddenMine.length === 1) {
            hiddenMine[0].revealed = true;
            revealedTileObj = hiddenMine[0];
            revealedNow = _state.allTilesMap[hiddenMine[0].id];
          } else if (hiddenMine.length > 1) {
            if (!_isDevMode && curPlayer.isBot) {
              const pick = hiddenMine[Math.floor(Math.random() * hiddenMine.length)];
              pick.revealed = true;
              revealedTileObj = pick;
              revealedNow = _state.allTilesMap[pick.id];
            } else {
              _state.phase = 'pick_own_reveal';
              _state.lastActionMsg = `${curPlayer.name} 님이 ${targetPlayer.name} 님의 ${targetColorKr} 타일을 [${guessLabel}]로 지목했으나 빗나감! 공개할 내 타일을 선택하세요.`;
              _state.eventSeq = (_state.eventSeq || 0) + 1;
              _state.lastEvent = {
                seq: _state.eventSeq,
                type: 'guess',
                actorId: curPlayer.id,
                actorName: curPlayer.name,
                targetPlayerId: targetPlayer.id,
                targetColor: meta.color,
                tileId: targetTile.id,
                guessLabel,
                correct: false,
                revealedSelfTileId: null
              };
              if (window.Sound && typeof Sound.playError === 'function') Sound.playError();
              _bumpTurnTimerFields(TURN_SECONDS);
              _syncAndRender();
              _startTurnTimer(TURN_SECONDS);
              return;
            }
          }
        }

        if (window.Sound && typeof Sound.playError === 'function') Sound.playError();

        const revStr = revealedNow
          ? `${revealedNow.color === 'black' ? '검정' : '흰색'} [${revealedNow.isJoker ? '-' : revealedNow.num}] 공개`
          : '공개할 타일 없음';
        _state.lastActionMsg = `${curPlayer.name} 님이 ${targetPlayer.name} 님의 ${targetColorKr} 타일을 [${guessLabel}]로 지목했으나 빗나감 · ${revStr}`;
        _state.eventSeq = (_state.eventSeq || 0) + 1;
        _state.lastEvent = {
          seq: _state.eventSeq,
          type: 'guess',
          actorId: curPlayer.id,
          actorName: curPlayer.name,
          targetPlayerId: targetPlayer.id,
          targetColor: meta.color,
          tileId: targetTile.id,
          guessLabel,
          correct: false,
          revealedSelfTileId: revealedTileObj ? revealedTileObj.id : null
        };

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
      _state.eventSeq = (_state.eventSeq || 0) + 1;
      _state.lastEvent = { seq: _state.eventSeq, type: 'reveal_self', playerId: curPlayer.id, tileId: tile.id };
      if (curPlayer.tiles.every(t => t.revealed)) {
        curPlayer.eliminated = true;
      }
      const alive = _state.players.filter(p => !p.eliminated);
      if (alive.length <= 1) {
        _finishGame(alive[0], 700);
        return;
      }
      _advanceTurn();
      return;
    }

    // 5. 연속 추리 중단
    if (act === 'stop' && _state.phase === 'continue_or_stop') {
      clearInterval(_turnTimer);
      clearTimeout(_botTimer);
      _state.lastActionMsg = `${curPlayer.name} 님이 추리를 마치고 턴을 넘겼습니다.`;
      _state.eventSeq = (_state.eventSeq || 0) + 1;
      _state.lastEvent = { seq: _state.eventSeq, type: 'stop', actorId: curPlayer.id };
      _advanceTurn();
    }
  }

  function _advanceTurn() {
    _closeGuessModal();
    _state.drawnTileId = null;
    _state.drawnPendingColor = null;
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
    _bumpTurnTimerFields(TURN_SECONDS);
    _syncAndRender();
    _startTurnTimer(TURN_SECONDS);
  }

  function _finishGame(winner, delayMs) {
    _closeGuessModal();
    clearInterval(_turnTimer);
    clearTimeout(_botTimer);
    _state.phase = 'gameover';
    _state.turnRemainingSec = 0;
    _state.drawnPendingColor = null;
    _state.winnerId = winner ? winner.id : null;
    _state.players.forEach(p => p.tiles.forEach(t => { t.revealed = true; }));
    if (winner) {
      _state.lastActionMsg = `${winner.name} 님이 최후의 승자가 되었습니다!`;
    }
    _state.eventSeq = (_state.eventSeq || 0) + 1;
    _state.lastEvent = { seq: _state.eventSeq, type: 'gameover', winnerId: _state.winnerId };

    const iWon = winner && String(winner.id) === _myId;
    _syncAndRender();
    _scheduleGameOverCallback(!!iWon, delayMs);
  }

  function _scheduleGameOverCallback(iWonOverride, delayMs) {
    if (_endResultScheduled || !_onResult) return;
    _endResultScheduled = true;
    const iWon = (typeof iWonOverride === 'boolean')
      ? iWonOverride
      : (_state.winnerId && String(_state.winnerId) === _myId);
    clearTimeout(_endTimer);
    _endTimer = setTimeout(() => {
      if (_onResult) _onResult(!!iWon);
    }, typeof delayMs === 'number' ? delayMs : 2400);
  }

  /* ═══════════════════════════════════════════════════════════════════
     4. 턴 타이머 & 논리 추론형 봇
     ═══════════════════════════════════════════════════════════════════ */
  function _startTurnTimer(initialSec = TURN_SECONDS) {
    clearInterval(_turnTimer);
    clearTimeout(_botTimer);
    if (_state.phase === 'gameover') return;

    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer || curPlayer.eliminated) return;

    const startSec = Math.max(0, Math.round(initialSec));
    _turnTimeLeft = startSec;
    _turnDeadlineMs = Date.now() + startSec * 1000;
    _lastSyncedTimerSeq = typeof _state.turnTimerSeq === 'number' ? _state.turnTimerSeq : _state.eventSeq;
    _lastWarnSec = -1;
    _updateTurnHud();

    if (!_isDevMode && curPlayer.isBot && _isHost) {
      const thinkDelay = 850 + Math.random() * 850;
      _botTimer = setTimeout(() => _executeBotStep(curPlayer), thinkDelay);
    }

    _turnTimer = setInterval(() => {
      if (_state.phase === 'gameover') {
        clearInterval(_turnTimer);
        return;
      }
      const remMs = Math.max(0, _turnDeadlineMs - Date.now());
      const nextLeft = Math.max(0, Math.ceil(remMs / 1000));
      const isMine = _isDevMode || String(curPlayer.id) === _myId;

      if (nextLeft !== _turnTimeLeft) {
        _turnTimeLeft = nextLeft;
        if (_isHost) _state.turnRemainingSec = nextLeft;
        if (isMine && nextLeft > 0 && nextLeft <= 10 && nextLeft !== _lastWarnSec) {
          const isFirstLowWarn = (_lastWarnSec === -1);
          _lastWarnSec = nextLeft;
          if ((nextLeft === 10 || nextLeft <= 5 || isFirstLowWarn) && window.Sound && typeof Sound.playTimerUrgent === 'function') {
            Sound.playTimerUrgent(nextLeft);
          }
        }
      }
      _updateTurnHud(remMs);

      if (nextLeft <= 0) {
        clearInterval(_turnTimer);
        if (!_isDevMode && curPlayer.isBot) return;
        if (_isHost) {
          _handleTimeoutForCurrent(curPlayer);
        } else if (String(curPlayer.id) === _myId) {
          _sendTimeoutFallback(curPlayer);
        }
      }
    }, 100);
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

  function _sendAction(payload) {
    if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({ type: 'codebreaker_action', playerId: _myId, payload });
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

        const jokerId = `${meta.color === 'black' ? 'b' : 'w'}_joker`;
        if (!knownIds.has(jokerId) && candidates.length === 0) {
          candidates.push('joker');
        }

        const pool = candidates.length > 0 ? candidates : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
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
      <div class="codebreaker-wrap">
        <!-- 상단 통일 HUD 바 -->
        <div class="codebreaker-hud-bar game-hud-bar has-top-timer" id="cb-hud-bar">
          <div class="game-top-timer-track" aria-hidden="true">
            <div class="game-top-timer-fill" id="cb-timer-fill"></div>
          </div>
          <div class="turn-indicator" id="cb-turn-indicator">
            <span class="turn-label" id="cb-turn-label">
              <i class="fa-solid fa-key"></i>
              <span id="cb-turn-text">준비 중...</span>
            </span>
          </div>
          <div class="game-hud-group">
            <span class="game-hud-pill is-neutral" id="cb-deck-pill">남은 타일: 0</span>
            <span class="game-hud-pill is-accent" id="cb-stage-pill">대기</span>
            <button type="button" class="btn-hud-action" id="btn-cb-rules">
              <i class="fa-solid fa-book-open"></i> <span>규칙</span>
            </button>
          </div>
        </div>

        <!-- 메인 테이블 -->
        <div class="codebreaker-board card">
          <div class="cb-opponents-grid" id="cb-opponents-grid"></div>

          <div class="cb-center-bar" id="cb-center-bar">
            <div class="cb-log-banner" id="cb-log-banner">타일을 확인하는 중입니다...</div>
            <div class="cb-action-strip" id="cb-action-strip"></div>
          </div>

          <div class="cb-my-rack-card" id="cb-my-rack-card">
            <div class="cb-my-rack-header">
              <span class="cb-my-rack-title"><i class="fa-solid fa-shield-halved"></i> <span id="cb-my-rack-owner">내 타일</span> <span class="cb-sub-guide">(오름차순 · 동수 검정 우선)</span></span>
              <span class="cb-my-rack-status" id="cb-my-rack-status"></span>
            </div>
            <div class="cb-my-tiles-row" id="cb-my-tiles-row"></div>
          </div>
        </div>

        <!-- 숫자 선택 키패드 팝업 -->
        <div class="cb-guess-modal hidden" id="cb-guess-modal">
          <div class="cb-guess-card card">
            <div class="cb-guess-header">
              <span id="cb-guess-target-title">타일 숫자 선택</span>
              <button type="button" class="btn-icon sm" id="btn-close-cb-guess"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="cb-keypad-grid" id="cb-keypad-grid"></div>
          </div>
        </div>

        <!-- 규칙 안내 모달 -->
        <div class="cb-rules-modal hidden" id="cb-rules-modal">
          <div class="cb-rules-content card">
            <div class="cb-guess-header">
              <span><i class="fa-solid fa-key" style="color:var(--green);"></i> 코드 브레이커 규칙</span>
              <button type="button" class="btn-icon sm" id="btn-close-cb-rules"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="cb-rules-body">
              <p><strong>1. 타일 정렬</strong>: 모든 타일은 왼쪽부터 오른쪽으로 <strong>작은 수 → 큰 수</strong> 순서로 놓입니다. 같은 숫자라면 <strong>검정이 왼쪽, 흰색이 오른쪽</strong>입니다.</p>
              <p><strong>2. 와일드(-)</strong>: <strong>-</strong> 타일은 원하는 위치 아무 곳에나 비밀리에 끼워 넣을 수 있습니다. (상대에게는 일반 타일을 뽑은 것처럼 보입니다)</p>
              <p><strong>3. 턴 진행</strong>: 내 턴마다 덱에서 타일을 1장 뽑은 뒤 상대방의 비공개 타일을 지목해 숫자를 맞힙니다.</p>
              <p><strong>4. 적중 vs 실패</strong>: 맞히면 계속 추리하거나 안전하게 턴을 마칠 수 있습니다. 틀리면 <strong>방금 뽑은 내 타일이 공개</strong>됩니다.</p>
              <p><strong>5. 승리 조건</strong>: 상대방의 모든 타일을 공개시키면 탈락! 최후까지 타일이 남은 플레이어가 승리합니다.</p>
            </div>
          </div>
        </div>
      </div>
    `;

    const keypad = document.getElementById('cb-keypad-grid');
    if (keypad) {
      const items = [...Array(12).keys(), 'joker'];
      keypad.innerHTML = items.map(v => `
        <button type="button" class="cb-key-btn ${v === 'joker' ? 'is-joker' : ''}" data-val="${v}">
          ${v === 'joker' ? '- (와일드)' : v}
        </button>
      `).join('');

      keypad.querySelectorAll('.cb-key-btn').forEach(btn => {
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

    const closeGuess = document.getElementById('btn-close-cb-guess');
    const guessModal = document.getElementById('cb-guess-modal');
    if (closeGuess && guessModal) {
      closeGuess.addEventListener('click', _closeGuessModal);
      guessModal.addEventListener('click', (e) => {
        if (e.target === guessModal) _closeGuessModal();
      });
    }

    const rulesBtn = document.getElementById('btn-cb-rules');
    const rulesModal = document.getElementById('cb-rules-modal');
    const closeRules = document.getElementById('btn-close-cb-rules');
    if (rulesBtn && rulesModal) {
      rulesBtn.addEventListener('click', () => rulesModal.classList.remove('hidden'));
      rulesModal.addEventListener('click', (e) => {
        if (e.target === rulesModal) rulesModal.classList.add('hidden');
      });
    }
    if (closeRules && rulesModal) {
      closeRules.addEventListener('click', () => rulesModal.classList.add('hidden'));
    }

    if (typeof ResizeObserver !== 'undefined') {
      if (_resizeObserver) {
        try { _resizeObserver.disconnect(); } catch (_) {}
      }
      _resizeObserver = new ResizeObserver(() => {
        _updateDynamicCardSizes();
      });
      const board = _container.querySelector('.codebreaker-board');
      const myRow = document.getElementById('cb-my-tiles-row');
      if (board) _resizeObserver.observe(board);
      if (myRow) _resizeObserver.observe(myRow);
    }

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (_container) _updateDynamicCardSizes();
      });
    }
  }

  function _onWindowResize() {
    clearTimeout(_resizeTimer);
    _resizeTimer = setTimeout(() => {
      if (_container) _updateDynamicCardSizes();
    }, 90);
  }

  const _CB_ROW_VARS = ['--cb-card-w', '--cb-card-h', '--cb-card-fs', '--cb-card-gap', '--cb-card-radius', '--cb-slot-w', '--cb-slot-h'];

  function _clearCbVars(el) {
    if (!el || !el.style) return;
    _CB_ROW_VARS.forEach(k => {
      if (typeof el.style.removeProperty === 'function') el.style.removeProperty(k);
      else if (typeof el.style.setProperty === 'function') el.style.setProperty(k, '');
    });
  }

  function _fitTwoRowTiles(rowEl, opts) {
    if (!rowEl || !rowEl.children) return;
    const items = Array.from(rowEl.children);
    if (items.length === 0) {
      _clearCbVars(rowEl);
      return;
    }

    const boxW = rowEl.clientWidth || (typeof rowEl.getBoundingClientRect === 'function' ? rowEl.getBoundingClientRect().width : 0);
    if (!boxW) return;

    const isSlot = items.map(el => el.classList && el.classList.contains('cb-joker-slot-btn'));
    const availW = Math.max(120, boxW - 4);
    const maxH = opts.maxH;

    let chosen = null;
    for (let s = 1.0; s >= opts.minScale - 0.001; s -= 0.04) {
      const clamped = Math.max(opts.minScale, Math.round(s * 100) / 100);
      const w = Math.max(opts.minW, Math.round(opts.baseW * clamped));
      const h = Math.max(opts.minH, Math.round(opts.baseH * clamped));
      const slotW = Math.max(16, Math.round(w * 0.56));
      const gap = Math.max(3, Math.round(opts.baseGap * (clamped < 0.78 ? 0.65 : 1)));

      let rows = 1;
      let curW = 0;
      for (let i = 0; i < items.length; i++) {
        const iw = isSlot[i] ? slotW : w;
        if (curW > 0 && curW + gap + iw > availW) {
          rows++;
          curW = iw;
        } else {
          curW += (curW > 0 ? gap : 0) + iw;
        }
      }
      const totalH = rows * h + Math.max(0, rows - 1) * gap;
      if (rows <= 2 && totalH <= maxH) {
        chosen = { s: clamped, w, h, slotW, gap };
        break;
      }
    }

    if (!chosen) {
      const s = opts.minScale;
      chosen = {
        s,
        w: opts.minW,
        h: opts.minH,
        slotW: Math.max(15, Math.round(opts.minW * 0.56)),
        gap: Math.max(3, Math.round(opts.baseGap * 0.65))
      };
    }

    if (chosen.s >= 0.99) {
      _clearCbVars(rowEl);
      return;
    }

    const fs = Math.max(0.72, +(opts.baseFs * chosen.s).toFixed(2));
    rowEl.style.setProperty('--cb-card-w', `${chosen.w}px`);
    rowEl.style.setProperty('--cb-card-h', `${chosen.h}px`);
    rowEl.style.setProperty('--cb-card-fs', `${fs}rem`);
    rowEl.style.setProperty('--cb-card-gap', `${chosen.gap}px`);
    rowEl.style.setProperty('--cb-card-radius', `${chosen.w < 30 ? 6 : 8}px`);
    rowEl.style.setProperty('--cb-slot-w', `${chosen.slotW}px`);
    rowEl.style.setProperty('--cb-slot-h', `${Math.max(26, chosen.h - 4)}px`);
  }

  /**
   * 카드 수와 화면 크기에 따라:
   * - 한 줄이면 중앙 정렬
   * - 카드가 많아지면 2줄로 자연 줄바꿈
   * - 더 많아지면 2줄 안에서 카드 크기를 자동 축소 (화면 상하 흔들림 없음)
   */
  function _updateDynamicCardSizes() {
    if (!_container) return;
    const winW = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1200;
    const isMobile = winW <= 640;
    const isTiny = winW <= 375;

    const myRow = document.getElementById('cb-my-tiles-row');
    if (myRow) {
      _fitTwoRowTiles(myRow, isMobile
        ? {
            baseW: isTiny ? 38 : 42,
            baseH: isTiny ? 48 : 52,
            baseFs: isTiny ? 1.06 : 1.15,
            baseGap: 6,
            maxH: isTiny ? 104 : 112,
            minW: 22,
            minH: 30,
            minScale: 0.54
          }
        : {
            baseW: 50,
            baseH: 70,
            baseFs: 1.38,
            baseGap: 9,
            maxH: 156,
            minW: 32,
            minH: 44,
            minScale: 0.62
          }
      );
    }

    const oppsGrid = document.getElementById('cb-opponents-grid');
    if (oppsGrid) {
      const oppRows = oppsGrid.querySelectorAll('.cb-tiles-row');
      oppRows.forEach(rowEl => {
        _fitTwoRowTiles(rowEl, isMobile
          ? {
              baseW: isTiny ? 33 : 36,
              baseH: isTiny ? 42 : 46,
              baseFs: isTiny ? 0.96 : 1.04,
              baseGap: 5,
              maxH: isTiny ? 88 : 98,
              minW: 20,
              minH: 27,
              minScale: 0.54
            }
          : {
              baseW: 44,
              baseH: 62,
              baseFs: 1.25,
              baseGap: 7,
              maxH: 136,
              minW: 28,
              minH: 38,
              minScale: 0.62
            }
        );
      });
    }
  }

  function _openGuessModal(targetPlayer, tile) {
    const modal = document.getElementById('cb-guess-modal');
    const title = document.getElementById('cb-guess-target-title');
    if (!modal || !title) return;
    const meta = _state.allTilesMap[tile.id];
    const colorText = meta.color === 'black' ? '검정' : '흰색';
    _pendingGuessTarget = { playerId: targetPlayer.id, tileId: tile.id };

    const oppsGrid = document.getElementById('cb-opponents-grid');
    if (oppsGrid) {
      oppsGrid.querySelectorAll('.cb-tile.is-picked').forEach(el => el.classList.remove('is-picked'));
      oppsGrid.querySelectorAll('.cb-tile.is-targetable').forEach(el => {
        if (String(el.dataset.pid) === String(targetPlayer.id) && el.dataset.tid === tile.id) {
          el.classList.add('is-picked');
        }
      });
    }
    if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();

    title.textContent = `${targetPlayer.name} · ${colorText} 타일 추리`;
    modal.classList.remove('hidden');
  }

  function _closeGuessModal() {
    _pendingGuessTarget = null;
    const oppsGrid = document.getElementById('cb-opponents-grid');
    if (oppsGrid) {
      oppsGrid.querySelectorAll('.cb-tile.is-picked').forEach(el => el.classList.remove('is-picked'));
    }
    const modal = document.getElementById('cb-guess-modal');
    if (modal) {
      const actEl = (typeof document !== 'undefined') ? document.activeElement : null;
      if (actEl && typeof modal.contains === 'function' && modal.contains(actEl) && typeof actEl.blur === 'function') {
        actEl.blur();
      }
      modal.classList.add('hidden');
    }
  }

  function _getActiveViewPlayer() {
    if (_isDevMode) {
      return _state.players[_state.currentTurnIdx] || _state.players.find(p => String(p.id) === _myId) || _state.players[0];
    }
    return _state.players.find(p => String(p.id) === _myId) || _state.players[0];
  }

  function _isControllableTurn() {
    const cur = _state.players[_state.currentTurnIdx];
    return !_pendingActionLock && _state.phase !== 'gameover' && !!cur && (_isDevMode || String(cur.id) === _myId);
  }

  function _dispatchAction(payload) {
    if (_isHost) {
      const actorId = _isDevMode
        ? (_state.players[_state.currentTurnIdx]?.id || _myId)
        : _myId;
      _handleAction(payload, actorId);
    } else if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      _pendingActionLock = true;
      _renderActionStrip();
      P2P.send({
        type: 'codebreaker_action',
        playerId: _myId,
        payload
      });
    }
  }

  function _syncAndRender() {
    if (!_container) return;

    // 모바일에서 DOM 갱신/빗나감 배지 표시 시 자동 아래 스크롤 방지 (포커스 해제 + 스크롤 위치 고정)
    const gameScreen = document.getElementById('screen-game');
    const savedGameScroll = gameScreen ? gameScreen.scrollTop : 0;
    const savedWinY = (typeof window !== 'undefined' && typeof window.scrollY === 'number') ? window.scrollY : 0;
    const activeEl = (typeof document !== 'undefined') ? document.activeElement : null;
    if (activeEl && typeof _container.contains === 'function' && _container.contains(activeEl) && typeof activeEl.blur === 'function') {
      activeEl.blur();
    }

    const curPlayer = _state.players[_state.currentTurnIdx];
    const isMyTurn = _isControllableTurn();
    const viewPlayer = _getActiveViewPlayer();
    const viewId = viewPlayer ? String(viewPlayer.id) : _myId;
    const ev = _state.lastEvent;
    const isNewEv = !!(ev && typeof ev.seq === 'number' && ev.seq > _playedEventSeq);

    // 1. 상대방 랙
    const oppsGrid = document.getElementById('cb-opponents-grid');
    if (oppsGrid) {
      const opps = _state.players.filter(p => String(p.id) !== viewId);
      const canClickTarget = isMyTurn && (_state.phase === 'guess' || _state.phase === 'continue_or_stop');
      oppsGrid.classList.toggle('is-multi-opp', opps.length >= 2);

      oppsGrid.innerHTML = opps.map((opp, oppIdx) => {
        const isTurn = curPlayer && String(curPlayer.id) === String(opp.id) && _state.phase !== 'gameover';
        const isWin = _state.winnerId && String(_state.winnerId) === String(opp.id);

        // 아직 위치 미확정인 와일드 타일을 끝자리에 임시 표시하지 않고, 확정 시 최종 자리에 1회만 삽입해 자리 이동 위화감/노출 방지
        const tilesHtml = opp.tiles.map((t, tIdx) => {
          const meta = _state.allTilesMap[t.id];
          const isOpen = !!t.revealed || _state.phase === 'gameover';
          const numStr = isOpen ? (meta.isJoker ? '-' : String(meta.num)) : '';
          const clickable = !t.revealed && canClickTarget && !opp.eliminated;
          const isNew = _state.drawnTileId === t.id && !t.revealed;
          const isPickedNow = clickable && _pendingGuessTarget &&
            String(_pendingGuessTarget.playerId) === String(opp.id) &&
            _pendingGuessTarget.tileId === t.id;

          let animCls = '';
          let fxBadgeHtml = '';
          if (isNewEv) {
            if (ev.type === 'deal') {
              animCls = ' is-dealt';
            } else if ((ev.type === 'draw' || ev.type === 'place_joker')
              && String(ev.playerId) === String(opp.id) && ev.tileId === t.id) {
              animCls = ' is-sliding-in';
            } else if (ev.type === 'guess' && String(ev.targetPlayerId) === String(opp.id) && ev.tileId === t.id) {
              const gTxt = _escapeHtml(ev.guessLabel != null ? ev.guessLabel : '?');
              animCls = ev.correct ? ' is-just-picked-hit' : ' is-just-picked-miss';
              fxBadgeHtml = ev.correct
                ? `<span class="cb-fx-badge is-hit"><i class="fa-solid fa-crosshairs"></i> [${gTxt}] 적중!</span>`
                : `<span class="cb-fx-badge is-miss"><i class="fa-solid fa-crosshairs"></i> [${gTxt}]? 빗나감</span>`;
            } else if ((ev.type === 'guess' && !ev.correct && ev.revealedSelfTileId === t.id && String(ev.actorId) === String(opp.id))
              || (ev.type === 'reveal_self' && String(ev.playerId) === String(opp.id) && ev.tileId === t.id)) {
              animCls = ' is-just-revealed-penalty';
            }
          }

          return `
            <button type="button"
              class="cb-tile is-${meta.color} ${isOpen ? 'is-revealed' : 'is-hidden'} ${clickable ? 'is-targetable' : ''} ${isPickedNow ? 'is-picked' : ''}${animCls}"
              style="--cb-idx:${oppIdx * 4 + tIdx};"
              data-pid="${_escapeHtml(opp.id)}"
              data-tid="${_escapeHtml(t.id)}"
              ${clickable ? '' : 'disabled'}>
              <span class="cb-tile-num">${numStr || '?'}</span>
              ${clickable ? '<span class="cb-pick-hand" aria-hidden="true"><i class="fa-solid fa-hand-pointer"></i></span>' : ''}
              ${isNew ? '<span class="cb-tile-tag">NEW</span>' : ''}
              ${fxBadgeHtml}
            </button>
          `;
        }).join('');

        const cardId = (opp.profileCard && opp.profileCard !== 'default' && /^[a-z0-9-]{1,32}$/.test(String(opp.profileCard))) ? String(opp.profileCard) : '';
        const cardCls = cardId ? `pcard-theme-${cardId}` : '';
        const frameRaw = String(opp.avatarFrame || '').trim().replace(/_/g, '-');
        const frameCls = (frameRaw && frameRaw !== 'default' && frameRaw !== 'frame-default' && /^[a-z0-9-]{1,32}$/.test(frameRaw))
          ? (frameRaw.startsWith('frame-') ? frameRaw : `frame-${frameRaw}`) : '';
        const safeBg = /^#[0-9a-fA-F]{3,8}$/.test(String(opp.avatarColor || '').trim()) ? String(opp.avatarColor).trim() : '#38a169';
        const safeAvIcon = /^(?:ga-avatar ga-av-[a-z0-9-]{1,24}|fa-(?:solid|regular) fa-[a-z0-9-]{1,24})$/.test(String(opp.avatarIcon || '').trim())
          ? String(opp.avatarIcon).trim() : 'ga-avatar ga-av-dog';

        return `
          <div class="cb-opp-card ${cardCls} ${isTurn ? 'is-turn' : ''} ${opp.eliminated ? 'is-out' : ''} ${isWin ? 'is-win' : ''}">
            <div class="cb-opp-head">
              <span class="g-mini-opp-av ${cardCls} ${frameCls}" style="${cardCls ? '' : `background:${safeBg};`}"><i class="${safeAvIcon}" aria-hidden="true"></i></span>
              <span class="cb-opp-name">${_escapeHtml(opp.name)}</span>
              ${opp.eliminated
                ? '<span class="cb-state-chip is-out">탈락</span>'
                : isWin
                  ? '<span class="cb-state-chip is-win">승리</span>'
                  : isTurn
                    ? '<span class="cb-state-chip is-turn">차례</span>'
                    : ''}
            </div>
            <div class="cb-tiles-row">${tilesHtml}</div>
          </div>
        `;
      }).join('');

      oppsGrid.querySelectorAll('.cb-tile.is-targetable').forEach(btn => {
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
    const logBanner = document.getElementById('cb-log-banner');
    if (logBanner) {
      if (_state.phase === 'place_joker' && isMyTurn && _state.drawnTileId) {
        const pm = _state.allTilesMap[_state.drawnTileId];
        const pColorKr = (pm && pm.color === 'white') ? '흰색' : '검정';
        logBanner.textContent = `${curPlayer.name} 님이 ${pColorKr} 와일드(-) 타일을 뽑았습니다.`;
      } else {
        logBanner.textContent = _state.lastActionMsg || '';
      }
    }
    _renderActionStrip();

    // 3. 내 타일 랙
    const me = viewPlayer;
    const myRow = document.getElementById('cb-my-tiles-row');
    const myStatus = document.getElementById('cb-my-rack-status');
    const myRackOwner = document.getElementById('cb-my-rack-owner');
    if (myRackOwner && me) {
      myRackOwner.textContent = (String(me.id) === _myId) ? '내 타일' : `${me.name}의 타일`;
    }
    if (me && myRow) {
      const canPickOwn = isMyTurn && _state.phase === 'pick_own_reveal';

      if (myStatus) {
        if (me.eliminated) myStatus.textContent = '탈락함';
        else if (String(_state.winnerId) === String(me.id)) myStatus.textContent = '최종 승리';
        else {
          const hiddenCnt = me.tiles.filter(t => !t.revealed).length;
          myStatus.textContent = `생존 타일 ${hiddenCnt}개`;
        }
      }

      if (isMyTurn && _state.phase === 'place_joker') {
        let html = `<button type="button" class="cb-joker-slot-btn" data-pos="0"><i class="fa-solid fa-arrow-down"></i></button>`;
        me.tiles.forEach((t, idx) => {
          const m = _state.allTilesMap[t.id];
          html += `
            <div class="cb-tile is-mine is-${m.color} ${t.revealed ? 'is-revealed' : ''}">
              <span class="cb-tile-num">${m.isJoker ? '-' : m.num}</span>
              ${t.revealed ? '<span class="cb-tile-tag is-open">공개</span>' : ''}
            </div>
            <button type="button" class="cb-joker-slot-btn" data-pos="${idx + 1}"><i class="fa-solid fa-arrow-down"></i></button>
          `;
        });
        myRow.innerHTML = html;
        myRow.querySelectorAll('.cb-joker-slot-btn').forEach(slotBtn => {
          slotBtn.addEventListener('click', () => {
            _dispatchAction({ action: 'place_joker', insertIdx: Number(slotBtn.dataset.pos) });
          });
        });
      } else {
        myRow.innerHTML = me.tiles.map((t, idx) => {
          const m = _state.allTilesMap[t.id];
          const isNew = _state.drawnTileId === t.id;
          const clickable = canPickOwn && !t.revealed;
          let myAnimCls = '';
          let myFxBadgeHtml = '';
          if (isNewEv) {
            if (ev.type === 'deal') {
              myAnimCls = ' is-dealt';
            } else if ((ev.type === 'draw' || ev.type === 'place_joker')
              && String(ev.playerId) === String(me.id) && ev.tileId === t.id) {
              myAnimCls = ' is-sliding-in';
            } else if (ev.type === 'guess' && String(ev.targetPlayerId) === String(me.id) && ev.tileId === t.id) {
              const gTxt = _escapeHtml(ev.guessLabel != null ? ev.guessLabel : '?');
              myAnimCls = ev.correct ? ' is-just-picked-hit' : ' is-just-picked-miss';
              myFxBadgeHtml = ev.correct
                ? `<span class="cb-fx-badge is-hit"><i class="fa-solid fa-crosshairs"></i> [${gTxt}] 적중!</span>`
                : `<span class="cb-fx-badge is-miss"><i class="fa-solid fa-crosshairs"></i> [${gTxt}]? 빗나감</span>`;
            } else if ((ev.type === 'guess' && !ev.correct && ev.revealedSelfTileId === t.id && String(ev.actorId) === String(me.id))
              || (ev.type === 'reveal_self' && String(ev.playerId) === String(me.id) && ev.tileId === t.id)) {
              myAnimCls = ' is-just-revealed-penalty';
            }
          }
          return `
            <div class="cb-tile is-mine is-${m.color} ${t.revealed ? 'is-revealed' : ''} ${clickable ? 'is-targetable' : ''}${myAnimCls}" style="--cb-idx:${idx};" data-tid="${_escapeHtml(t.id)}">
              <span class="cb-tile-num">${m.isJoker ? '-' : m.num}</span>
              ${t.revealed ? '<span class="cb-tile-tag is-open">공개</span>' : (isNew ? '<span class="cb-tile-tag">NEW</span>' : '')}
              ${myFxBadgeHtml}
            </div>
          `;
        }).join('');

        if (canPickOwn) {
          myRow.querySelectorAll('.cb-tile.is-targetable').forEach(el => {
            el.addEventListener('click', () => {
              _dispatchAction({ action: 'pick_own_reveal', tileId: el.dataset.tid });
            });
          });
        }
      }
    }

    if (isNewEv) {
      _playCbEventSfx(ev);
      _playedEventSeq = ev.seq;
    }

    _updateTurnHud();
    _updateDynamicCardSizes();

    // 내 차례 시작 시 알림음 (호스트·게스트 공통)
    if (_state.phase !== 'gameover' && curPlayer) {
      const turnKey = `${_state.roundCount}:${curPlayer.id}`;
      if (turnKey !== _lastNotifiedTurnKey) {
        _lastNotifiedTurnKey = turnKey;
        if ((_isDevMode || String(curPlayer.id) === _myId) && window.Sound && typeof Sound.playTurnNotify === 'function') {
          const delayMs = (isNewEv && ev && ev.type !== 'deal') ? 190 : 60;
          clearTimeout(_turnChimeTimer);
          _turnChimeTimer = setTimeout(() => {
            if (_state.phase !== 'gameover' && window.Sound && typeof Sound.playTurnNotify === 'function') {
              Sound.playTurnNotify();
            }
          }, delayMs);
        }
      }
    }

    // 인게임 참가자 사이드바 턴 테두리 동기화
    if (_state.phase !== 'gameover' && curPlayer && String(curPlayer.id) !== _lastReportedTurnId) {
      _lastReportedTurnId = String(curPlayer.id);
      if (typeof window !== 'undefined' && window.App && typeof window.App.updateInGameTurn === 'function') {
        window.App.updateInGameTurn(curPlayer.id);
      }
    }

    // 모바일 자동 스크롤 점프 차단: DOM 갱신 전 스크롤 위치 복원
    const restoreScroll = () => {
      if (gameScreen && gameScreen.scrollTop !== savedGameScroll) {
        gameScreen.scrollTop = savedGameScroll;
      }
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function' && typeof window.scrollY === 'number' && window.scrollY !== savedWinY) {
        window.scrollTo(window.scrollX || 0, savedWinY);
      }
    };
    restoreScroll();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(restoreScroll);
    }

    _broadcastMaskedState();
  }

  function _maskStateForPeer(state, viewerPeerId) {
    const cloned = JSON.parse(JSON.stringify(state));
    const isGameOver = cloned.phase === 'gameover';
    const vid = String(viewerPeerId || '');
    const curPlayer = Array.isArray(cloned.players) ? cloned.players[cloned.currentTurnIdx] : null;
    const isViewerCurTurn = !!(vid && curPlayer && String(curPlayer.id) === vid);

    // 1. 덱 타일 값 완전 은닉 (길이만 유지)
    let blackLen = Array.isArray(state.deckBlack) ? state.deckBlack.length : 0;
    let whiteLen = Array.isArray(state.deckWhite) ? state.deckWhite.length : 0;

    // 2. 타인이 와일드 배치 중일 때는 와일드 획득 사실·색상까지 숨김
    const hideOtherJokerPhase = !isGameOver && cloned.phase === 'place_joker' && !isViewerCurTurn;
    if (hideOtherJokerPhase) {
      if (cloned.drawnPendingColor === 'black') blackLen += 1;
      else if (cloned.drawnPendingColor === 'white') whiteLen += 1;
      cloned.phase = 'draw';
      cloned.drawnPendingColor = null;
      cloned.drawnTileId = null;
    }

    cloned.deckBlack = new Array(blackLen).fill('hidden_black');
    cloned.deckWhite = new Array(whiteLen).fill('hidden_white');

    // 3. 플레이어별 비공개 타일 마스킹 (공개 색 정보만 남기고 숫자/와일드/실제 ID 차단)
    const realToOpaque = new Map();
    const maskedMap = {};
    const srcMap = state.allTilesMap || {};

    if (Array.isArray(cloned.players)) {
      cloned.players = cloned.players.map(p => {
        if (!p || !Array.isArray(p.tiles)) return p;
        const isOwner = !!(vid && String(p.id) === vid);
        p.tiles = p.tiles.map((t, idx) => {
          if (isGameOver || isOwner || t.revealed) {
            if (srcMap[t.id]) maskedMap[t.id] = srcMap[t.id];
            return t;
          }
          const realMeta = srcMap[t.id] || {};
          const color = realMeta.color === 'white' ? 'white' : 'black';
          const opaqueId = `hidden_${p.id}_${idx}`;
          realToOpaque.set(t.id, opaqueId);
          maskedMap[opaqueId] = { id: opaqueId, color, num: null, isJoker: false, sortKey: -1, hidden: true };
          return { id: opaqueId, revealed: false, hidden: true };
        });
        return p;
      });
    }

    // 4. drawnTileId 및 lastEvent 내 비공개 타일 ID 치환/차단
    if (!isGameOver && !hideOtherJokerPhase && cloned.drawnTileId) {
      if (realToOpaque.has(cloned.drawnTileId)) {
        cloned.drawnTileId = realToOpaque.get(cloned.drawnTileId);
      } else if (!maskedMap[cloned.drawnTileId]) {
        // 본인이 와일드 배치 중인 경우(place_joker) 본인에게만 해당 타일 메타 유지
        if (isViewerCurTurn && srcMap[cloned.drawnTileId]) {
          maskedMap[cloned.drawnTileId] = srcMap[cloned.drawnTileId];
        } else {
          cloned.drawnTileId = null;
        }
      }
    }

    if (!isGameOver && cloned.lastEvent) {
      if (hideOtherJokerPhase && cloned.lastEvent.type === 'place_joker') {
        cloned.lastEvent = null;
      } else {
        if (cloned.lastEvent.tileId) {
          if (realToOpaque.has(cloned.lastEvent.tileId)) {
            cloned.lastEvent.tileId = realToOpaque.get(cloned.lastEvent.tileId);
          } else if (!maskedMap[cloned.lastEvent.tileId]) {
            cloned.lastEvent.tileId = null;
          }
        }
        if (cloned.lastEvent.revealedSelfTileId && !maskedMap[cloned.lastEvent.revealedSelfTileId]) {
          cloned.lastEvent.revealedSelfTileId = null;
        }
      }
    }

    cloned.allTilesMap = maskedMap;
    return cloned;
  }

  function _broadcastMaskedState(targetPeerId) {
    if (!_isHost || _isDevMode || typeof P2P === 'undefined' || typeof P2P.send !== 'function') return;
    if (targetPeerId) {
      P2P.send({ type: 'codebreaker_sync', state: _maskStateForPeer(_state, targetPeerId) }, targetPeerId);
      return;
    }
    const peerIds = typeof P2P.getAuthorizedPeers === 'function'
      ? P2P.getAuthorizedPeers()
      : _state.players.filter(p => !p.isHost && !p.isBot && p.id).map(p => p.id);
    peerIds.forEach(peerId => {
      if (!peerId) return;
      P2P.send({ type: 'codebreaker_sync', state: _maskStateForPeer(_state, peerId) }, peerId);
    });
  }

  function _playCbEventSfx(ev) {
    if (!ev || !window.Sound) return;
    const playId = (id, fb) => {
      if (typeof Sound.play === 'function') Sound.play(id);
      else if (typeof fb === 'function') fb();
    };
    if (ev.type === 'deal') {
      playId('deal', Sound.playHwatuDeal);
    } else if (ev.type === 'draw') {
      playId('code.pick', Sound.playTileDraw);
    } else if (ev.type === 'place_joker') {
      if (_isDevMode || String(ev.playerId) === _myId) {
        playId('code.input', () => Sound.playTileDrop && Sound.playTileDrop(1, false));
      }
    } else if (ev.type === 'guess') {
      if (ev.correct) playId('code.hit', Sound.playDing);
      else playId('code.miss', Sound.playError);
    } else if (ev.type === 'reveal_self') {
      playId('code.lock', () => Sound.playTileDrop && Sound.playTileDrop(1, !_isDevMode && String(ev.playerId) !== _myId));
    } else if (ev.type === 'stop') {
      playId('code.lock', Sound.playPieceMove);
    } else if (ev.type === 'gameover') {
      const iWon = ev.winnerId && String(ev.winnerId) === _myId;
      if (iWon) playId('code.solve', Sound.playWin);
      else if (typeof Sound.playLose === 'function') Sound.playLose();
    }
  }

  function _renderActionStrip() {
    const strip = document.getElementById('cb-action-strip');
    if (!strip) return;

    const isMyTurn = _isControllableTurn();

    if (!isMyTurn) {
      strip.innerHTML = '';
      return;
    }

    if (_state.phase === 'draw') {
      const bCnt = _state.deckBlack.length;
      const wCnt = _state.deckWhite.length;
      strip.innerHTML = `
        <button type="button" class="cb-act-btn is-black" id="btn-cb-draw-black" ${bCnt <= 0 ? 'disabled' : ''}>
          검정 타일 뽑기 (${bCnt})
        </button>
        <button type="button" class="cb-act-btn is-white" id="btn-cb-draw-white" ${wCnt <= 0 ? 'disabled' : ''}>
          흰색 타일 뽑기 (${wCnt})
        </button>
      `;
      const bBtn = document.getElementById('btn-cb-draw-black');
      const wBtn = document.getElementById('btn-cb-draw-white');
      if (bBtn) bBtn.addEventListener('click', () => _dispatchAction({ action: 'draw', color: 'black' }));
      if (wBtn) wBtn.addEventListener('click', () => _dispatchAction({ action: 'draw', color: 'white' }));
    } else if (_state.phase === 'place_joker') {
      const m = _state.allTilesMap[_state.drawnTileId];
      const colorClass = m ? `is-${m.color}` : 'is-black';
      const colorBadge = m ? (m.color === 'black' ? '검정' : '흰색') : '';
      strip.innerHTML = `
        <div class="cb-tile ${colorClass} cb-holding-joker" aria-label="배치할 와일드 타일">
          <span class="cb-tile-num">-</span>
          <span class="cb-tile-tag">NEW</span>
        </div>
        <span class="cb-prompt-pill"><i class="fa-solid fa-arrows-left-right"></i> ${colorBadge} 와일드(-) 획득! 아래 화살표(↓)를 눌러 원하는 위치에 꽂으세요</span>
      `;
    } else if (_state.phase === 'guess') {
      strip.innerHTML = `<span class="cb-prompt-pill"><i class="fa-solid fa-crosshairs"></i> 상대방의 물음표(?) 타일을 클릭해 숫자를 추리하세요</span>`;
    } else if (_state.phase === 'continue_or_stop') {
      strip.innerHTML = `
        <span class="cb-prompt-pill is-hit">적중!</span>
        <button type="button" class="cb-act-btn is-stop" id="btn-cb-stop-turn">
          <i class="fa-solid fa-hand"></i> 안전하게 턴 넘기기
        </button>
      `;
      const sBtn = document.getElementById('btn-cb-stop-turn');
      if (sBtn) sBtn.addEventListener('click', () => _dispatchAction({ action: 'stop' }));
    } else if (_state.phase === 'pick_own_reveal') {
      strip.innerHTML = `<span class="cb-prompt-pill is-warn">오답! 아래 내 비공개 타일 중 공개할 1개를 선택하세요</span>`;
    } else {
      strip.innerHTML = '';
    }
  }

  function _updateTurnHud(remMsOverride) {
    const turnLabel = document.getElementById('cb-turn-label');
    const turnText = document.getElementById('cb-turn-text');
    const deckPill = document.getElementById('cb-deck-pill');
    const stagePill = document.getElementById('cb-stage-pill');
    const timerFill = document.getElementById('cb-timer-fill');

    const curPlayer = _state.players[_state.currentTurnIdx];
    const isMine = curPlayer && (_isDevMode || String(curPlayer.id) === _myId);
    const isActualMe = curPlayer && String(curPlayer.id) === _myId;

    if (deckPill) {
      const hideBlack = (_state.phase === 'place_joker' && !isMine && _state.drawnPendingColor === 'black') ? 1 : 0;
      const hideWhite = (_state.phase === 'place_joker' && !isMine && _state.drawnPendingColor === 'white') ? 1 : 0;
      deckPill.textContent = `덱: 검정 ${_state.deckBlack.length + hideBlack} · 흰색 ${_state.deckWhite.length + hideWhite}`;
    }

    // place_joker 는 본인에게만 '와일드 배치'로 보이고, 상대방에게는 아직 '타일 뽑기' 중인 것처럼 노출
    const stageLabels = {
      draw: '타일 뽑기',
      place_joker: isMine ? '와일드 배치' : '타일 뽑기',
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
      if (timerFill) {
        timerFill.style.width = '0%';
        timerFill.className = 'game-top-timer-fill';
      }
      const w = _state.players.find(p => String(p.id) === String(_state.winnerId));
      turnText.textContent = w ? `${w.name} 님 승리` : '게임 종료';
      return;
    }

    if (!curPlayer) return;
    const isUrgent = _turnTimeLeft > 0 && _turnTimeLeft <= 10;
    if (turnLabel) {
      turnLabel.className = `turn-label ${isMine ? 'my-turn' : 'opp-turn'}${isUrgent ? ' is-time-urgent' : ''}`;
    }
    turnText.textContent = isActualMe
      ? `내 턴 ${_turnTimeLeft}초`
      : (_isDevMode ? `${curPlayer.name} 턴 ${_turnTimeLeft}초` : `${curPlayer.name} ${_turnTimeLeft}초`);

    if (timerFill) {
      const totalMs = TURN_SECONDS * 1000;
      const remMs = (typeof remMsOverride === 'number')
        ? remMsOverride
        : (_turnDeadlineMs > 0 ? Math.max(0, _turnDeadlineMs - Date.now()) : _turnTimeLeft * 1000);
      const pct = Math.max(0, Math.min(100, (remMs / totalMs) * 100));
      timerFill.style.width = `${pct.toFixed(1)}%`;
      timerFill.className = `game-top-timer-fill${isMine ? '' : ' is-opp'}${isUrgent ? ' is-urgent' : ''}`;
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     6. P2P 메시지 & 스냅샷 & 중도 이탈 처리
     ═══════════════════════════════════════════════════════════════════ */
  function _onP2PMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;
    if (data.type === 'codebreaker_action') {
      if (_isHost && data.payload) {
        const verifiedActor = (senderId && senderId !== 'host') ? senderId : data.playerId;
        _handleAction(data.payload, verifiedActor);
      }
    } else if (data.type === 'codebreaker_sync') {
      if (!_isHost && data.state) {
        _state = data.state;
        _pendingActionLock = false;
        _closeGuessModal();
        _syncAndRender();
        if (_state.phase === 'gameover') {
          clearInterval(_turnTimer);
          clearTimeout(_botTimer);
          _lastSyncedTimerSeq = -1;
          _scheduleGameOverCallback();
        } else {
          const incomingSeq = typeof _state.turnTimerSeq === 'number' ? _state.turnTimerSeq : _state.eventSeq;
          if (incomingSeq !== _lastSyncedTimerSeq) {
            const sec = (typeof _state.turnRemainingSec === 'number') ? _state.turnRemainingSec : TURN_SECONDS;
            _startTurnTimer(sec);
          }
        }
      }
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (!_isHost) return;
    if (_state.phase !== 'gameover' && _turnDeadlineMs > 0) {
      _state.turnRemainingSec = Math.max(1, Math.ceil((_turnDeadlineMs - Date.now()) / 1000));
    }
    _broadcastMaskedState(targetPeerId);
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
        _finishGame(alive[0], 700);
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
if (typeof window !== 'undefined') window.CodeBreakerGame = CodeBreakerGame;
