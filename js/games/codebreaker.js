/**
 * codebreaker.js — 코드 브레이커 (배치 T: 상단 상대 타일 · 중앙 상시 숫자판 · 하단 내 타일/행동 · 우측 무경계 채팅)
 * - 숫자판(0~11, -)을 늘 보여주고, 공개된 타일과 오름차순 순서만으로 답이 될 수 없는 숫자를 자동 소거
 * - 상대 비공개 타일 값은 절대로 참조·노출하지 않음(_maskStateForPeer + 순수 공개 정보 추론)
 * - 0~11 검정/흰색 타일 24장 + 와일드(-) 2장 = 26장, 2~4인 P2P · 논리 추론 봇 지원
 */
const CodeBreakerGame = (() => {
  'use strict';

  const BOT_NICKNAMES = ['민준', '서연', '지훈', '하은', '도윤', '수빈', '현우', '예진', '주원', '유진'];
  const TURN_SECONDS = 25;

  let _container = null;
  let _rootEl = null;
  let _onResult = null;
  let _context = null;
  let _myId = 'host';
  let _isHost = false;
  let _isDevMode = false;

  let _state = {
    players: [],
    deckBlack: [],
    deckWhite: [],
    allTilesMap: {},
    currentTurnIdx: 0,
    phase: 'draw', // 'draw' | 'place_joker' | 'guess' | 'continue_or_stop' | 'pick_own_reveal' | 'gameover'
    drawnTileId: null,
    drawnPendingColor: null,
    lastActionMsg: '',
    winnerId: null,
    roundCount: 1,
    eventSeq: 0,
    lastEvent: null,
    guessHistory: [],
    turnTimerSeq: 0,
    turnRemainingSec: TURN_SECONDS
  };

  let _aimTarget = null;      // { playerId, tileId }
  let _selectedVal = null;    // 0..11 | 'joker' | null
  let _activeGuessFx = null;  // { targetPlayerId, tileId, actorName, guessLabel, correct }
  let _guessFxTimer = null;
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

  function _escapeHtml(str) {
    if (window.GachiStage && typeof window.GachiStage.escapeHtml === 'function') {
      return window.GachiStage.escapeHtml(str);
    }
    return String(str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[m]);
  }

  function _euroRo(val) {
    const s = String(val);
    if (s === 'joker' || s === '-') return '-로';
    const num = Number(s);
    // 0(영), 3(삼), 6(육), 10(십) -> '으로' / 1(일), 7(칠), 8(팔), 11(십일)(ㄹ받침) 및 2,4,5,9(받침없음) -> '로'
    if (num === 0 || num === 3 || num === 6 || num === 10) return `${num}으로`;
    return `${num}로`;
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

    map.b_joker = { id: 'b_joker', color: 'black', num: -1, isJoker: true, sortKey: -1 };
    blackIds.push('b_joker');
    map.w_joker = { id: 'w_joker', color: 'white', num: -1, isJoker: true, sortKey: -1 };
    whiteIds.push('w_joker');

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
    const normals = tiles.filter((t) => !map[t.id].isJoker);
    const jokers = tiles.filter((t) => map[t.id].isJoker);

    normals.sort((a, b) => map[a.id].sortKey - map[b.id].sortKey);

    const result = [...normals];
    jokers.forEach((jTile) => {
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

    _aimTarget = null;
    _selectedVal = null;
    _activeGuessFx = null;
    clearTimeout(_guessFxTimer);
    _guessFxTimer = null;
    _pendingActionLock = false;
    _playedEventSeq = 0;
    _lastReportedTurnId = null;
    _lastNotifiedTurnKey = '';
    _lastSyncedTimerSeq = -1;
    _lastWarnSec = -1;
    _turnDeadlineMs = 0;
    clearTimeout(_endTimer);
    clearTimeout(_turnChimeTimer);
    _endResultScheduled = false;

    const rawPlayers = (_context.players && _context.players.length > 0)
      ? _context.players.slice(0, 4)
      : [{ id: _myId, name: '나', isHost: true }];

    let botNickIdx = 0;
    const shuffledNicks = _shuffle([...BOT_NICKNAMES]);

    _state.players = rawPlayers.map((p) => {
      let name = p.name || '플레이어';
      if (!_isDevMode && p.isBot && (!p.name || p.name.startsWith('테스트봇') || p.name.startsWith('봇') || p.name.startsWith('Bot'))) {
        name = shuffledNicks[botNickIdx++ % shuffledNicks.length];
      }
      return {
        id: String(p.id),
        name,
        isBot: _isDevMode ? false : !!p.isBot,
        avatarIcon: p.avatarIcon || 'ga-avatar ga-av-dog',
        avatarColor: p.avatarColor || '#38a169',
        profileCard: p.profileCard || 'default',
        avatarFrame: p.avatarFrame || 'default',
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
    clearTimeout(_turnChimeTimer);
    _endResultScheduled = false;
    _aimTarget = null;
    _selectedVal = null;
    _activeGuessFx = null;
    clearTimeout(_guessFxTimer);
    _guessFxTimer = null;
    _playedEventSeq = 0;
    _lastReportedTurnId = null;
    _lastNotifiedTurnKey = '';
    _lastSyncedTimerSeq = -1;
    _lastWarnSec = -1;
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
    }
    _rootEl = null;
    if (_container) {
      _container.innerHTML = '';
      _container = null;
    }
  }

  function _setupInitialDeal() {
    const { map, blackIds, whiteIds } = _buildTileDeck();
    _state.allTilesMap = map;
    _state.deckBlack = blackIds;
    _state.deckWhite = whiteIds;
    _state.winnerId = null;
    _state.roundCount = 1;

    const perPlayer = _state.players.length >= 4 ? 3 : 4;
    _state.players.forEach((p) => {
      p.tiles = [];
      p.eliminated = false;
      for (let i = 0; i < perPlayer; i++) {
        const wantBlack = (i % 2 === 0 && _state.deckBlack.length > 0) || _state.deckWhite.length === 0;
        const tid = wantBlack ? _state.deckBlack.pop() : _state.deckWhite.pop();
        if (tid) p.tiles.push({ id: tid, revealed: false });
      }
      p.tiles = _sortPlayerTiles(p.tiles, _state.allTilesMap);
    });

    _state.currentTurnIdx = Math.floor(Math.random() * _state.players.length);
    _state.drawnTileId = null;
    _state.drawnPendingColor = null;
    _state.phase = (_getTotalDeckCount() > 0) ? 'draw' : 'guess';
    _state.lastActionMsg = `${_state.players[_state.currentTurnIdx].name}부터 시작해요.`;
    _state.eventSeq = (_state.eventSeq || 0) + 1;
    _state.lastEvent = { seq: _state.eventSeq, type: 'deal' };
    _state.guessHistory = [];
    _bumpTurnTimerFields(TURN_SECONDS);

    _syncAndRender();
    _startTurnTimer(TURN_SECONDS);
  }

  function _getTotalDeckCount() {
    return (_state.deckBlack ? _state.deckBlack.length : 0) + (_state.deckWhite ? _state.deckWhite.length : 0);
  }

  /* ═══════════════════════════════════════════════════════════════════
     3. 순수 공개 정보 기반 불가능 숫자 소거 (상대 숨긴 숫자 미참조 보장)
     ═══════════════════════════════════════════════════════════════════ */
  function _computePublicDeduction(targetOpp, targetIdx, viewPlayer) {
    const allValues = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 'joker'];
    const result = {
      possibleSet: new Set(),
      leftBoundNum: null,
      rightBoundNum: null,
      hasSameColorEliminated: false,
      targetColor: 'black'
    };

    if (!targetOpp || !Array.isArray(targetOpp.tiles) || targetIdx < 0 || targetIdx >= targetOpp.tiles.length) {
      return result;
    }

    const targetTile = targetOpp.tiles[targetIdx];
    const targetMeta = _state.allTilesMap[targetTile.id];
    const targetColor = (targetMeta && targetMeta.color === 'white') ? 'white' : 'black';
    result.targetColor = targetColor;

    // 1. 공개된 타일 + 내(관전자 제외) 타일만 수집 — 상대 비공개 타일 값은 절대 읽지 않음
    const knownSameColorNums = new Set();
    let knownSameColorJoker = false;
    const viewerId = viewPlayer ? String(viewPlayer.id) : '';

    _state.players.forEach((p) => {
      const isMine = viewerId && String(p.id) === viewerId;
      (p.tiles || []).forEach((t) => {
        if (!t.revealed && !isMine) return;
        const m = _state.allTilesMap[t.id];
        if (!m || m.hidden || m.color !== targetColor) return;
        if (m.isJoker) knownSameColorJoker = true;
        else if (typeof m.num === 'number' && m.num >= 0) knownSameColorNums.add(m.num);
      });
    });

    // 2. 같은 상대 줄에서 왼쪽/오른쪽 가장 가까운 "공개된 일반 타일"만으로 순서 범위 계산
    let minSort = -1;
    for (let l = targetIdx - 1; l >= 0; l--) {
      const lt = targetOpp.tiles[l];
      if (!lt.revealed) continue;
      const lm = _state.allTilesMap[lt.id];
      if (lm && !lm.hidden && !lm.isJoker && typeof lm.sortKey === 'number' && lm.sortKey >= 0) {
        minSort = lm.sortKey;
        result.leftBoundNum = lm.num;
        break;
      }
    }

    let maxSort = 24;
    for (let r = targetIdx + 1; r < targetOpp.tiles.length; r++) {
      const rt = targetOpp.tiles[r];
      if (!rt.revealed) continue;
      const rm = _state.allTilesMap[rt.id];
      if (rm && !rm.hidden && !rm.isJoker && typeof rm.sortKey === 'number' && rm.sortKey >= 0) {
        maxSort = rm.sortKey;
        result.rightBoundNum = rm.num;
        break;
      }
    }

    allValues.forEach((val) => {
      if (val === 'joker') {
        if (!knownSameColorJoker) result.possibleSet.add('joker');
        return;
      }
      const sk = targetColor === 'black' ? val * 2 : val * 2 + 1;
      const inRange = sk > minSort && sk < maxSort;
      if (!inRange) return;
      if (knownSameColorNums.has(val)) {
        result.hasSameColorEliminated = true;
        return;
      }
      result.possibleSet.add(val);
    });

    return result;
  }

  /* ═══════════════════════════════════════════════════════════════════
     4. 게임 액션 처리 (호스트 권위)
     ═══════════════════════════════════════════════════════════════════ */
  function _handleAction(payload, actorId) {
    if (!_isHost || !payload || _state.phase === 'gameover') return;
    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer || String(curPlayer.id) !== String(actorId)) return;

    const act = payload.action;

    if (act === 'draw' && _state.phase === 'draw') {
      const color = payload.color === 'white' ? 'white' : 'black';
      let tid = null;
      if (color === 'black' && _state.deckBlack.length > 0) tid = _state.deckBlack.pop();
      else if (color === 'white' && _state.deckWhite.length > 0) tid = _state.deckWhite.pop();
      else if (_state.deckBlack.length > 0) tid = _state.deckBlack.pop();
      else if (_state.deckWhite.length > 0) tid = _state.deckWhite.pop();

      if (!tid) {
        clearInterval(_turnTimer);
        clearTimeout(_botTimer);
        _state.phase = 'guess';
        _state.drawnTileId = null;
        _state.drawnPendingColor = null;
        _state.lastActionMsg = `${curPlayer.name} 추리를 시작해요.`;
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
          _state.lastActionMsg = `${curPlayer.name} ${colorKr} 타일을 뽑았어요.`;
          const randPos = Math.floor(Math.random() * (curPlayer.tiles.length + 1));
          _insertTileIntoHand(curPlayer, tid, randPos);
          _state.drawnPendingColor = null;
          _state.phase = 'guess';
          _state.eventSeq = (_state.eventSeq || 0) + 1;
          _state.lastEvent = { seq: _state.eventSeq, type: 'draw', playerId: curPlayer.id, tileId: tid };
        } else {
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
        _state.lastActionMsg = `${curPlayer.name} ${colorKr} 타일을 뽑았어요.`;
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
      _state.lastActionMsg = `${curPlayer.name} ${colorKr} 타일을 뽑았어요.`;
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

    if (act === 'guess' && (_state.phase === 'guess' || _state.phase === 'continue_or_stop')) {
      const targetPlayer = _state.players.find((p) => String(p.id) === String(payload.targetPlayerId));
      if (!targetPlayer || targetPlayer.eliminated || String(targetPlayer.id) === String(curPlayer.id)) return;
      let targetTile = targetPlayer.tiles.find((t) => t.id === payload.tileId);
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
      _aimTarget = null;
      _selectedVal = null;

      if (isCorrect) {
        targetTile.revealed = true;
        const label = meta.isJoker ? '-' : String(meta.num);
        const colorKr = meta.color === 'black' ? '검정' : '흰';

        if (targetPlayer.tiles.every((t) => t.revealed)) {
          targetPlayer.eliminated = true;
          _state.lastActionMsg = `${targetPlayer.name}의 ${colorKr} 타일 ${label} 적중! 탈락했어요.`;
        } else {
          _state.lastActionMsg = `${targetPlayer.name}의 ${colorKr} 타일 ${label} 적중! 계속 추리하거나 넘길 수 있어요.`;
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
        if (!Array.isArray(_state.guessHistory)) _state.guessHistory = [];
        _state.guessHistory.push({
          seq: _state.eventSeq,
          actorId: curPlayer.id,
          actorName: curPlayer.name,
          targetPlayerId: targetPlayer.id,
          targetName: targetPlayer.name,
          targetColor: meta.color,
          tileId: targetTile.id,
          guessLabel: label,
          correct: true
        });
        if (_state.guessHistory.length > 24) _state.guessHistory = _state.guessHistory.slice(-24);

        const alive = _state.players.filter((p) => !p.eliminated);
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
        let revealedNow = null;
        let revealedTileObj = null;

        if (_state.drawnTileId) {
          const myDrawn = curPlayer.tiles.find((t) => t.id === _state.drawnTileId);
          if (myDrawn && !myDrawn.revealed) {
            myDrawn.revealed = true;
            revealedTileObj = myDrawn;
            revealedNow = _state.allTilesMap[myDrawn.id];
          }
        }
        if (!revealedNow) {
          const hiddenMine = curPlayer.tiles.filter((t) => !t.revealed);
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
              _state.lastActionMsg = `${guessLabel}은 틀렸어요! 공개할 내 타일을 고르세요.`;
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
              if (!Array.isArray(_state.guessHistory)) _state.guessHistory = [];
              _state.guessHistory.push({
                seq: _state.eventSeq,
                actorId: curPlayer.id,
                actorName: curPlayer.name,
                targetPlayerId: targetPlayer.id,
                targetName: targetPlayer.name,
                targetColor: meta.color,
                tileId: targetTile.id,
                guessLabel,
                correct: false
              });
              if (_state.guessHistory.length > 24) _state.guessHistory = _state.guessHistory.slice(-24);
              _bumpTurnTimerFields(TURN_SECONDS);
              _syncAndRender();
              _startTurnTimer(TURN_SECONDS);
              return;
            }
          }
        }

        const revStr = revealedNow
          ? `${revealedNow.color === 'black' ? '검정' : '흰'} ${revealedNow.isJoker ? '-' : revealedNow.num} 공개`
          : '';
        _state.lastActionMsg = `${curPlayer.name} 추리 빗나감${revStr ? ` (${revStr})` : ''}`;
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
        if (!Array.isArray(_state.guessHistory)) _state.guessHistory = [];
        _state.guessHistory.push({
          seq: _state.eventSeq,
          actorId: curPlayer.id,
          actorName: curPlayer.name,
          targetPlayerId: targetPlayer.id,
          targetName: targetPlayer.name,
          targetColor: meta.color,
          tileId: targetTile.id,
          guessLabel,
          correct: false
        });
        if (_state.guessHistory.length > 24) _state.guessHistory = _state.guessHistory.slice(-24);

        if (curPlayer.tiles.every((t) => t.revealed)) {
          curPlayer.eliminated = true;
        }

        const alive = _state.players.filter((p) => !p.eliminated);
        if (alive.length <= 1) {
          _finishGame(alive[0]);
          return;
        }

        _advanceTurn();
      }
      return;
    }

    if (act === 'pick_own_reveal' && _state.phase === 'pick_own_reveal') {
      const tile = curPlayer.tiles.find((t) => t.id === payload.tileId && !t.revealed);
      if (!tile) return;
      clearInterval(_turnTimer);
      tile.revealed = true;
      const meta = _state.allTilesMap[tile.id];
      _state.lastActionMsg = `${curPlayer.name} ${meta.color === 'black' ? '검정' : '흰'} ${meta.isJoker ? '-' : meta.num} 타일을 공개했어요.`;
      _state.eventSeq = (_state.eventSeq || 0) + 1;
      _state.lastEvent = { seq: _state.eventSeq, type: 'reveal_self', playerId: curPlayer.id, tileId: tile.id };
      if (curPlayer.tiles.every((t) => t.revealed)) {
        curPlayer.eliminated = true;
      }
      const alive = _state.players.filter((p) => !p.eliminated);
      if (alive.length <= 1) {
        _finishGame(alive[0], 700);
        return;
      }
      _advanceTurn();
      return;
    }

    if (act === 'stop' && _state.phase === 'continue_or_stop') {
      clearInterval(_turnTimer);
      clearTimeout(_botTimer);
      _state.lastActionMsg = `${curPlayer.name} 차례를 마쳤어요.`;
      _state.eventSeq = (_state.eventSeq || 0) + 1;
      _state.lastEvent = { seq: _state.eventSeq, type: 'stop', actorId: curPlayer.id };
      _advanceTurn();
    }
  }

  function _advanceTurn() {
    _aimTarget = null;
    _selectedVal = null;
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
    _aimTarget = null;
    _selectedVal = null;
    clearInterval(_turnTimer);
    clearTimeout(_botTimer);
    _state.phase = 'gameover';
    _state.turnRemainingSec = 0;
    _state.drawnPendingColor = null;
    _state.winnerId = winner ? winner.id : null;
    _state.players.forEach((p) => p.tiles.forEach((t) => { t.revealed = true; }));
    if (winner) {
      _state.lastActionMsg = `${winner.name} 승리!`;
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
     5. 턴 타이머 & 논리 추론형 봇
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
    _updateTimerBar();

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
      _updateTimerBar(remMs);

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
      const hidden = curPlayer.tiles.find((t) => !t.revealed);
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
      const hidden = curPlayer.tiles.find((t) => !t.revealed);
      if (hidden) _sendAction({ action: 'pick_own_reveal', tileId: hidden.id });
    } else if (_state.phase === 'guess') {
      const targets = _state.players.filter((p) => !p.eliminated && String(p.id) !== _myId);
      for (const tp of targets) {
        const ht = tp.tiles.find((t) => !t.revealed);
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
      if (move) _handleAction({ action: 'guess', targetPlayerId: move.targetPlayerId, tileId: move.tileId, guessValue: move.guessValue }, bot.id);
    }
  }

  function _computeLogicalGuess(actor) {
    const opponents = _state.players.filter((p) => !p.eliminated && String(p.id) !== String(actor.id));
    let bestOption = null;

    opponents.forEach((opp) => {
      opp.tiles.forEach((tile, idx) => {
        if (tile.revealed) return;
        const ded = _computePublicDeduction(opp, idx, actor);
        const pool = [...ded.possibleSet];
        const candidates = pool.length > 0 ? pool : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
        const chosen = candidates[Math.floor(Math.random() * Math.min(candidates.length, 3))];
        if (!bestOption || candidates.length < bestOption.candidateCount || (candidates.length === bestOption.candidateCount && Math.random() < 0.4)) {
          bestOption = {
            targetPlayerId: opp.id,
            tileId: tile.id,
            guessValue: chosen,
            candidateCount: candidates.length
          };
        }
      });
    });

    return bestOption;
  }

  /* ═══════════════════════════════════════════════════════════════════
     6. GachiStage T 배치 UI 렌더링
     ═══════════════════════════════════════════════════════════════════ */
  function _renderShell() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="g T codebreaker" id="codebreaker-stage">
        <div class="in">
          <header class="hd">
            <h1>코드 브레이커<span id="cb-deck-meta">남은 타일 0개</span></h1>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>
          <div class="op" id="cb-op-slot"></div>
          <main class="md" id="cb-md-slot"></main>
          <div class="hn" id="cb-hn-slot"></div>
          <div class="me" id="cb-me-slot"></div>
          <footer class="ac">
            <div class="tt">
              <h2 id="cb-prompt-title">준비 중이에요</h2>
              <p id="cb-prompt-sub">타일을 오름차순으로 추리하세요.</p>
            </div>
            <div class="bt" id="cb-action-btns"></div>
            <div class="tm"><i id="cb-timer-fill" style="width:100%"></i></div>
          </footer>
        </div>
      </div>
    `;

    _rootEl = document.getElementById('codebreaker-stage');
    if (window.GachiStage && _rootEl) {
      window.GachiStage.bindHeaderActions(_rootEl, {
        onRules: () => {
          window.GachiStage.openRulesModal(_rootEl, {
            id: 'codebreaker-rules-modal',
            title: '코드 브레이커 규칙',
            sections: [
              {
                heading: '타일 순서',
                lines: [
                  '모든 타일은 왼쪽부터 작은 수 → 큰 수 순서로 놓입니다.',
                  '같은 숫자라면 검정 타일이 왼쪽, 흰색 타일이 오른쪽에 옵니다.'
                ]
              },
              {
                heading: '와일드(-)와 추리',
                lines: [
                  '와일드(-) 타일은 원하는 자리 아무 곳에나 비밀리에 꽂을 수 있습니다.',
                  '내 차례에 타일을 한 장 뽑은 뒤 상대의 숨긴 타일을 골라 숫자를 맞힙니다.'
                ]
              },
              {
                heading: '적중 · 실패 · 승리',
                lines: [
                  '맞히면 계속 추리하거나 안전하게 차례를 넘길 수 있고, 틀리면 방금 뽑은 내 타일이 공개됩니다.',
                  '상대의 모든 타일을 공개시키면 탈락하며, 끝까지 숨긴 타일이 남은 사람이 이깁니다.'
                ]
              }
            ]
          });
        }
      });
    }
  }

  function _getActiveViewPlayer() {
    if (_isDevMode) {
      return _state.players[_state.currentTurnIdx] || _state.players.find((p) => String(p.id) === _myId) || _state.players[0];
    }
    return _state.players.find((p) => String(p.id) === _myId) || _state.players[0];
  }

  function _isControllableTurn() {
    const cur = _state.players[_state.currentTurnIdx];
    return !_pendingActionLock && _state.phase !== 'gameover' && !!cur && (_isDevMode || String(cur.id) === _myId);
  }

  function _getTargetableOpponentTiles(viewId) {
    const list = [];
    _state.players.forEach((opp) => {
      if (String(opp.id) === viewId || opp.eliminated) return;
      (opp.tiles || []).forEach((t, idx) => {
        if (!t.revealed) list.push({ opp, tile: t, idx });
      });
    });
    return list;
  }

  function _dispatchAction(payload) {
    if (_isHost) {
      const actorId = _isDevMode
        ? (_state.players[_state.currentTurnIdx]?.id || _myId)
        : _myId;
      _handleAction(payload, actorId);
    } else if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      _pendingActionLock = true;
      _renderStage();
      P2P.send({
        type: 'codebreaker_action',
        playerId: _myId,
        payload
      });
    }
  }

  function _syncAndRender() {
    if (!_container) return;
    const ev = _state.lastEvent;
    const isNewEv = !!(ev && typeof ev.seq === 'number' && ev.seq > _playedEventSeq);

    _renderStage();

    if (isNewEv) {
      if (ev.type === 'guess') {
        _activeGuessFx = {
          targetPlayerId: ev.targetPlayerId,
          tileId: ev.tileId,
          actorName: ev.actorName || '누군가',
          guessLabel: ev.guessLabel != null ? String(ev.guessLabel) : '?',
          correct: Boolean(ev.correct)
        };
        clearTimeout(_guessFxTimer);
        _guessFxTimer = setTimeout(() => {
          _activeGuessFx = null;
          _guessFxTimer = null;
          if (_container) _renderStage();
        }, 2200);
      }
      _playCbEventSfx(ev);
      _playedEventSeq = ev.seq;
    }

    const curPlayer = _state.players[_state.currentTurnIdx];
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

    if (_state.phase !== 'gameover' && curPlayer && String(curPlayer.id) !== _lastReportedTurnId) {
      _lastReportedTurnId = String(curPlayer.id);
      if (typeof window !== 'undefined' && window.App && typeof window.App.updateInGameTurn === 'function') {
        window.App.updateInGameTurn(curPlayer.id);
      }
    }

    _broadcastMaskedState();
  }

  function _renderStage() {
    if (!_container || !window.GachiStage) return;

    const curPlayer = _state.players[_state.currentTurnIdx];
    const isMyTurn = _isControllableTurn();
    const viewPlayer = _getActiveViewPlayer();
    const viewId = viewPlayer ? String(viewPlayer.id) : _myId;
    const isGuessingPhase = isMyTurn && (_state.phase === 'guess' || _state.phase === 'continue_or_stop');

    // 남은 타일 표기 (타인 와일드 배치 중 은닉 유지)
    const deckMeta = document.getElementById('cb-deck-meta');
    if (deckMeta) {
      const hideExtra = (_state.phase === 'place_joker' && !isMyTurn && _state.drawnPendingColor) ? 1 : 0;
      const totalRemain = _getTotalDeckCount() + hideExtra;
      deckMeta.textContent = `남은 타일 ${totalRemain}개`;
    }

    // 추리 가능한 타일 목록 (자동 선택 대신 사용자가 타일을 누르면 중앙 번호판 오픈!)
    const targetables = _getTargetableOpponentTiles(viewId);
    let aimedInfo = null;
    if (isGuessingPhase && targetables.length > 0) {
      if (_aimTarget) {
        aimedInfo = targetables.find(
          (x) => String(x.opp.id) === String(_aimTarget.playerId) && x.tile.id === _aimTarget.tileId
        ) || null;
      }
      if (!aimedInfo) {
        _aimTarget = null;
        _selectedVal = null;
      }
    } else {
      _aimTarget = null;
      _selectedVal = null;
    }

    // 1. 상단 상대 타일 좌석 (.op): 개수 숨김 + 프로필/닉네임 중앙 정렬 + 일시적 적중/오답 애니메이션
    const opSlot = document.getElementById('cb-op-slot');
    if (opSlot) {
      const opps = _state.players.filter((p) => String(p.id) !== viewId);
      opSlot.dataset.oppCount = String(opps.length);

      opSlot.innerHTML = opps.map((opp) => {
        const isTurn = curPlayer && String(curPlayer.id) === String(opp.id) && _state.phase !== 'gameover';
        const isWin = _state.winnerId && String(_state.winnerId) === String(opp.id);
        const oppCount = opp.tiles.length;
        const oppSizeCls = oppCount >= 10 ? ' cb-row-two cb-row-tight' : (oppCount >= 6 ? ' cb-row-two' : '');

        const tilesHtml = opp.tiles.map((t, idx) => {
          const meta = _state.allTilesMap[t.id] || { color: 'black', num: null, isJoker: false };
          const cCls = meta.color === 'white' ? 'w' : 'd';
          const colorKr = meta.color === 'white' ? '흰' : '검정';
          const isOpen = !!t.revealed || _state.phase === 'gameover';
          const fxMatch = _activeGuessFx && String(_activeGuessFx.targetPlayerId) === String(opp.id) && _activeGuessFx.tileId === t.id;
          const fxCls = fxMatch ? (_activeGuessFx.correct ? ' is-fx-hit' : ' is-fx-miss') : '';
          const fxBadge = fxMatch
            ? `<span class="cb-fx-toast ${_activeGuessFx.correct ? 'is-hit' : 'is-miss'}">[${_escapeHtml(_activeGuessFx.guessLabel)}] ${_activeGuessFx.correct ? '적중!' : '틀림'}</span>`
            : '';

          if (isOpen) {
            const label = meta.isJoker ? '-' : String(meta.num);
            return `<div class="cb-tile-slot"><span class="k ${cCls} op1${fxCls}" aria-label="${_escapeHtml(opp.name)} 공개 ${colorKr} ${label}">${label}</span>${fxBadge}</div>`;
          }
          const isAim = !!(aimedInfo && String(aimedInfo.opp.id) === String(opp.id) && aimedInfo.tile.id === t.id);
          const isNew = _state.drawnTileId === t.id;
          if (isGuessingPhase && !opp.eliminated) {
            return `<div class="cb-tile-slot"><button type="button" class="k ${cCls}${isAim ? ' aim' : ''}${isNew ? ' is-new' : ''}${fxCls}" data-pid="${_escapeHtml(opp.id)}" data-tid="${_escapeHtml(t.id)}" aria-label="${_escapeHtml(opp.name)} ${idx + 1}번째 ${colorKr} 타일${isAim ? ' 선택됨' : ''}">${isAim ? '?' : ''}</button>${fxBadge}</div>`;
          }
          return `<div class="cb-tile-slot"><span class="k ${cCls}${isNew ? ' is-new' : ''}${fxCls}" aria-label="${_escapeHtml(opp.name)} ${colorKr} 숨긴 타일"></span>${fxBadge}</div>`;
        }).join('');

        let subText = '';
        if (opp.eliminated) subText = '탈락';
        else if (isWin) subText = '이겼어요';
        else if (isTurn) subText = '생각 중';

        const strip = window.GachiStage.renderPlayerStrip({
          player: opp,
          subText,
          bigHtml: '',
          isTurn,
          isOut: !!opp.eliminated
        });
        return strip.replace('<div class="seat">', `<div class="seat cb-opp-seat"><div class="hl${oppSizeCls}">${tilesHtml}</div>`);
      }).join('');

      opSlot.querySelectorAll('button.k[data-pid][data-tid]').forEach((btn) => {
        btn.addEventListener('click', () => {
          _aimTarget = { playerId: btn.dataset.pid, tileId: btn.dataset.tid };
          _selectedVal = null;
          if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();
          _renderStage();
        });
      });
    }

    // 2. 중앙 영역 (.md) — 뽑기 색 선택(흑/백 버튼), 상대 프로필 아래 인라인 번호판, 일시적 적중/오답 배너
    const mdSlot = document.getElementById('cb-md-slot');
    if (mdSlot) {
      if (isMyTurn && _state.phase === 'draw') {
        const bCnt = _state.deckBlack.length;
        const wCnt = _state.deckWhite.length;
        const fxHtml = _activeGuessFx
          ? `<div class="cb-fx-banner ${_activeGuessFx.correct ? 'is-hit' : 'is-miss'}">${_escapeHtml(_activeGuessFx.actorName)} · [${_escapeHtml(_activeGuessFx.guessLabel)}] ${_activeGuessFx.correct ? '적중!' : '틀렸어요'}</div>`
          : '';
        const drawBtns = [];
        if (bCnt > 0) {
          drawBtns.push(`<button type="button" class="cb-draw-btn is-black" id="btn-cb-draw-black" aria-label="검정 타일 뽑기 (${bCnt}개 남음)"><span class="cb-draw-label">검정 뽑기</span><span class="cb-draw-cnt">${bCnt}개</span></button>`);
        }
        if (wCnt > 0) {
          drawBtns.push(`<button type="button" class="cb-draw-btn is-white" id="btn-cb-draw-white" aria-label="흰색 타일 뽑기 (${wCnt}개 남음)"><span class="cb-draw-label">흰색 뽑기</span><span class="cb-draw-cnt">${wCnt}개</span></button>`);
        }
        mdSlot.innerHTML = `
          <div class="cb-draw-panel" id="cb-draw-panel" role="region" aria-label="뽑을 타일 색상 선택">
            ${fxHtml}
            <div class="cb-draw-title">뽑을 타일 색을 고르세요</div>
            <div class="cb-draw-btns">${drawBtns.join('')}</div>
          </div>
        `;
        const bBtn = document.getElementById('btn-cb-draw-black');
        const wBtn = document.getElementById('btn-cb-draw-white');
        if (bBtn) bBtn.addEventListener('click', () => _dispatchAction({ action: 'draw', color: 'black' }));
        if (wBtn) wBtn.addEventListener('click', () => _dispatchAction({ action: 'draw', color: 'white' }));
      } else if (isGuessingPhase && aimedInfo) {
        const meta = _state.allTilesMap[aimedInfo.tile.id] || {};
        const cKr = meta.color === 'white' ? '흰' : '검정';
        const items = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 'joker'];
        const stopBtnHtml = (_state.phase === 'continue_or_stop')
          ? '<button type="button" class="cb-stop-btn" id="btn-cb-stop">차례 넘기기</button>'
          : '';
        mdSlot.innerHTML = `
          <div class="cb-md-stack">
            <div class="cb-inline-pad" id="cb-inline-pad" role="region" aria-label="숫자 선택 번호판">
              <div class="cb-pad-head">
                <span>${_escapeHtml(aimedInfo.opp.name)}의 ${aimedInfo.idx + 1}번째 ${cKr} 타일</span>
                <button type="button" class="cb-pad-close" id="btn-close-cb-pad" aria-label="번호판 닫기">×</button>
              </div>
              <div class="cb-keypad-grid" id="cb-inline-keypad">
                ${items.map((v) => {
                  const label = v === 'joker' ? '-' : String(v);
                  const ariaLabel = v === 'joker' ? '와일드(-)' : `${v}`;
                  return `<button type="button" class="cb-key-btn" data-val="${v}" aria-label="${ariaLabel}">${label}</button>`;
                }).join('')}
              </div>
            </div>
            ${stopBtnHtml}
          </div>
        `;
        mdSlot.querySelectorAll('.cb-key-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const raw = btn.dataset.val;
            const val = raw === 'joker' ? 'joker' : Number(raw);
            if (!_aimTarget || _pendingActionLock) return;
            if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();
            _dispatchAction({
              action: 'guess',
              targetPlayerId: _aimTarget.playerId,
              tileId: _aimTarget.tileId,
              guessValue: val
            });
          });
        });
        const closePadBtn = document.getElementById('btn-close-cb-pad');
        if (closePadBtn) {
          closePadBtn.addEventListener('click', () => {
            _aimTarget = null;
            _selectedVal = null;
            _renderStage();
          });
        }
        const stopBtn = document.getElementById('btn-cb-stop');
        if (stopBtn) {
          stopBtn.addEventListener('click', () => _dispatchAction({ action: 'stop' }));
        }
      } else if (isMyTurn && _state.phase === 'continue_or_stop') {
        const fxHtml = _activeGuessFx
          ? `<div class="cb-fx-banner ${_activeGuessFx.correct ? 'is-hit' : 'is-miss'}">${_escapeHtml(_activeGuessFx.actorName)} · [${_escapeHtml(_activeGuessFx.guessLabel)}] ${_activeGuessFx.correct ? '적중!' : '틀렸어요'}</div>`
          : '';
        mdSlot.innerHTML = `
          <div class="cb-stop-panel" id="cb-stop-panel">
            ${fxHtml}
            <button type="button" class="cb-stop-btn" id="btn-cb-stop">차례 넘기기</button>
          </div>
        `;
        const stopBtn = document.getElementById('btn-cb-stop');
        if (stopBtn) {
          stopBtn.addEventListener('click', () => _dispatchAction({ action: 'stop' }));
        }
      } else if (_activeGuessFx) {
        mdSlot.innerHTML = `
          <div class="cb-fx-banner ${_activeGuessFx.correct ? 'is-hit' : 'is-miss'}">
            ${_escapeHtml(_activeGuessFx.actorName)} · [${_escapeHtml(_activeGuessFx.guessLabel)}] ${_activeGuessFx.correct ? '적중!' : '틀렸어요'}
          </div>
        `;
      } else {
        mdSlot.innerHTML = '';
      }
    }

    // 3. 내 타일 랙 (.hn)
    const hnSlot = document.getElementById('cb-hn-slot');
    if (hnSlot && viewPlayer) {
      const isPlacingJoker = isMyTurn && _state.phase === 'place_joker';
      const isPickingOwn = isMyTurn && _state.phase === 'pick_own_reveal';
      const tileCount = viewPlayer.tiles.length + (isPlacingJoker ? viewPlayer.tiles.length + 1 : 0);
      const densityCls = tileCount >= 10 ? ' cb-crowded cb-row-two cb-row-tight' : (tileCount >= 6 ? ' cb-many cb-row-two' : '');

      if (isPlacingJoker) {
        let html = '<button type="button" class="k cb-joker-slot" data-pos="0" aria-label="맨 왼쪽에 와일드 넣기">↓</button>';
        viewPlayer.tiles.forEach((t, idx) => {
          const m = _state.allTilesMap[t.id] || { color: 'black', num: '?', isJoker: false };
          const cCls = m.color === 'white' ? 'w' : 'd';
          const label = m.isJoker ? '-' : String(m.num);
          html += `<span class="k ${cCls} l${t.revealed ? ' op1' : ''}">${label}</span>`;
          html += `<button type="button" class="k cb-joker-slot" data-pos="${idx + 1}" aria-label="${idx + 2}번째 자리에 와일드 넣기">↓</button>`;
        });
        hnSlot.innerHTML = `<div class="hand${densityCls}">${html}</div>`;
        hnSlot.querySelectorAll('.cb-joker-slot').forEach((btn) => {
          btn.addEventListener('click', () => {
            _dispatchAction({ action: 'place_joker', insertIdx: Number(btn.dataset.pos) });
          });
        });
      } else {
        hnSlot.innerHTML = `<div class="hand${densityCls}">${viewPlayer.tiles.map((t) => {
          const m = _state.allTilesMap[t.id] || { color: 'black', num: '?', isJoker: false };
          const cCls = m.color === 'white' ? 'w' : 'd';
          const label = m.isJoker ? '-' : String(m.num);
          const isNew = _state.drawnTileId === t.id && !t.revealed;
          if (isPickingOwn && !t.revealed) {
            return `<button type="button" class="k ${cCls} l aim" data-own-tid="${_escapeHtml(t.id)}" aria-label="${m.color === 'white' ? '흰' : '검정'} ${label} 공개">${label}</button>`;
          }
          return `<span class="k ${cCls} l${t.revealed ? ' op1' : ''}${isNew ? ' is-new' : ''}" aria-label="내 ${m.color === 'white' ? '흰' : '검정'} ${label}${t.revealed ? ' (공개됨)' : ''}">${label}</span>`;
        }).join('')}</div>`;

        if (isPickingOwn) {
          hnSlot.querySelectorAll('button[data-own-tid]').forEach((btn) => {
            btn.addEventListener('click', () => {
              _dispatchAction({ action: 'pick_own_reveal', tileId: btn.dataset.ownTid });
            });
          });
        }
      }
    }

    // 4. 내 좌석 (.me)
    const meSlot = document.getElementById('cb-me-slot');
    if (meSlot && viewPlayer) {
      const realMe = _state.players.find((p) => String(p.id) === _myId);
      const isSpectator = !_isDevMode && (!!(_context && _context.isSpectator) || !realMe);
      const hiddenCnt = viewPlayer.tiles.filter((t) => !t.revealed).length;
      const isMeTurn = _state.phase !== 'gameover' && curPlayer && String(curPlayer.id) === String(viewPlayer.id);
      let meSub = '숨긴 타일';
      if (viewPlayer.eliminated) meSub = '탈락';
      else if (_state.phase === 'gameover' && String(_state.winnerId) === String(viewPlayer.id)) meSub = '이겼어요';
      else if (isSpectator) meSub = '관전 중';

      meSlot.innerHTML = window.GachiStage.renderPlayerStrip({
        player: viewPlayer,
        nameOverride: isSpectator ? viewPlayer.name : (_isDevMode ? viewPlayer.name : '나'),
        subText: meSub,
        bigHtml: `${hiddenCnt}<small>개</small>`,
        isTurn: isMeTurn,
        isOut: !!viewPlayer.eliminated
      });
    }

    // 5. 하단 행동 막대 (.ac)
    _renderActionBar(curPlayer, isMyTurn, aimedInfo, null, targetables);
    _updateTimerBar();
  }

  function _renderActionBar(curPlayer, isMyTurn, aimedInfo, deduction, targetables) {
    const titleEl = document.getElementById('cb-prompt-title');
    const subEl = document.getElementById('cb-prompt-sub');
    const btnsEl = document.getElementById('cb-action-btns');
    if (!titleEl || !subEl || !btnsEl) return;

    if (_state.phase === 'gameover') {
      const w = _state.players.find((p) => String(p.id) === String(_state.winnerId));
      titleEl.textContent = w ? `${w.name} 승리!` : '경기가 끝났어요';
      subEl.textContent = '모든 타일이 공개됐어요.';
      btnsEl.innerHTML = '';
      return;
    }

    if (!isMyTurn) {
      titleEl.textContent = curPlayer ? `${curPlayer.name} 차례예요` : '차례를 기다리고 있어요';
      subEl.textContent = (_state.phase === 'place_joker')
        ? '상대가 타일을 고르고 있어요.'
        : (_state.lastActionMsg || '상대가 추리하고 있어요.');
      btnsEl.innerHTML = '';
      return;
    }

    if (_state.phase === 'draw') {
      const bCnt = _state.deckBlack.length;
      const wCnt = _state.deckWhite.length;
      titleEl.textContent = '타일을 한 장 뽑으세요';
      subEl.textContent = `가운데에서 색을 선택하세요 · 검정 ${bCnt}개, 흰색 ${wCnt}개`;
      btnsEl.innerHTML = '';
      return;
    }

    if (_state.phase === 'place_joker') {
      const pm = _state.allTilesMap[_state.drawnTileId];
      const colorKr = (pm && pm.color === 'white') ? '흰색' : '검정';
      titleEl.textContent = `${colorKr} 와일드(-)를 어디에 놓을까요?`;
      subEl.textContent = '내 타일 사이의 화살표(↓) 자리를 눌러 꽂아 주세요.';
      btnsEl.innerHTML = '';
      return;
    }

    if (_state.phase === 'pick_own_reveal') {
      titleEl.textContent = '공개할 내 타일을 고르세요';
      subEl.textContent = '추리가 빗나가서 숨긴 타일 하나를 공개해야 해요.';
      btnsEl.innerHTML = '';
      return;
    }

    // 'guess' | 'continue_or_stop'
    const aimedMeta = aimedInfo ? (_state.allTilesMap[aimedInfo.tile.id] || {}) : null;
    const colorKr = (aimedMeta && aimedMeta.color === 'white') ? '흰' : '검정';

    if (_state.phase === 'continue_or_stop') {
      titleEl.textContent = '적중! 한 번 더 맞혀 볼까요?';
      subEl.textContent = '상대 타일을 눌러 계속 추리하거나 차례를 넘길 수 있어요.';
    } else if (aimedInfo) {
      titleEl.textContent = `${aimedInfo.opp.name}의 ${colorKr} 타일은 몇 번일까요?`;
      subEl.textContent = '가운데 번호판에서 숫자를 고르세요.';
    } else {
      titleEl.textContent = '추리할 상대 타일을 눌러 주세요';
      subEl.textContent = '상대의 숨긴 타일을 누르면 0~11, - 번호판이 열려요.';
    }

    btnsEl.innerHTML = '';
  }

  function _updateTimerBar(remMsOverride) {
    const timerFill = document.getElementById('cb-timer-fill');
    if (!timerFill) return;
    if (_state.phase === 'gameover') {
      timerFill.style.width = '0%';
      return;
    }
    const totalMs = TURN_SECONDS * 1000;
    const remMs = (typeof remMsOverride === 'number')
      ? remMsOverride
      : (_turnDeadlineMs > 0 ? Math.max(0, _turnDeadlineMs - Date.now()) : _turnTimeLeft * 1000);
    const pct = Math.max(0, Math.min(100, (remMs / totalMs) * 100));
    timerFill.style.width = `${pct.toFixed(1)}%`;
  }

  /* ═══════════════════════════════════════════════════════════════════
     7. P2P 마스킹 동기화 & 스냅샷 & 중도 이탈 처리
     ═══════════════════════════════════════════════════════════════════ */
  function _maskStateForPeer(state, viewerPeerId) {
    const cloned = JSON.parse(JSON.stringify(state));
    const isGameOver = cloned.phase === 'gameover';
    const vid = String(viewerPeerId || '');
    const curPlayer = Array.isArray(cloned.players) ? cloned.players[cloned.currentTurnIdx] : null;
    const isViewerCurTurn = !!(vid && curPlayer && String(curPlayer.id) === vid);

    let blackLen = Array.isArray(state.deckBlack) ? state.deckBlack.length : 0;
    let whiteLen = Array.isArray(state.deckWhite) ? state.deckWhite.length : 0;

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

    const realToOpaque = new Map();
    const maskedMap = {};
    const srcMap = state.allTilesMap || {};

    if (Array.isArray(cloned.players)) {
      cloned.players = cloned.players.map((p) => {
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

    if (!isGameOver && !hideOtherJokerPhase && cloned.drawnTileId) {
      if (realToOpaque.has(cloned.drawnTileId)) {
        cloned.drawnTileId = realToOpaque.get(cloned.drawnTileId);
      } else if (!maskedMap[cloned.drawnTileId]) {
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

    if (Array.isArray(cloned.guessHistory)) {
      cloned.guessHistory = cloned.guessHistory.map((h) => {
        if (!h || !h.tileId) return h;
        const mappedId = realToOpaque.has(h.tileId) ? realToOpaque.get(h.tileId) : (maskedMap[h.tileId] ? h.tileId : null);
        return { ...h, tileId: mappedId };
      });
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
      : _state.players.filter((p) => !p.isHost && !p.isBot && p.id).map((p) => p.id);
    peerIds.forEach((peerId) => {
      if (!peerId) return;
      P2P.send({ type: 'codebreaker_sync', state: _maskStateForPeer(_state, peerId) }, peerId);
    });
  }

  function _playCbEventSfx(ev) {
    if (!ev || !window.Sound) return;
    if (ev.type === 'deal') {
      if (typeof Sound.playCardDeal === 'function') Sound.playCardDeal();
    } else if (ev.type === 'draw') {
      if (typeof Sound.playTilePickup === 'function') Sound.playTilePickup();
      else if (typeof Sound.playClick === 'function') Sound.playClick();
    } else if (ev.type === 'place_joker') {
      if ((_isDevMode || String(ev.playerId) === _myId) && typeof Sound.playTileDrop === 'function') Sound.playTileDrop();
    } else if (ev.type === 'guess') {
      if (ev.correct) {
        if (typeof Sound.playStone === 'function') Sound.playStone();
        else if (typeof Sound.playClick === 'function') Sound.playClick();
      } else {
        if (typeof Sound.playTileReset === 'function') Sound.playTileReset();
        else if (typeof Sound.playClick === 'function') Sound.playClick();
      }
    } else if (ev.type === 'reveal_self' || ev.type === 'stop') {
      if (typeof Sound.playTileDrop === 'function') Sound.playTileDrop();
      else if (typeof Sound.playClick === 'function') Sound.playClick();
    } else if (ev.type === 'gameover') {
      const iWon = ev.winnerId && String(ev.winnerId) === _myId;
      if (iWon && typeof Sound.playWin === 'function') Sound.playWin();
      else if (!iWon && typeof Sound.playLose === 'function') Sound.playLose();
    }
  }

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
        _aimTarget = null;
        _selectedVal = null;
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
    const idx = _state.players.findIndex((p) => String(p.id) === String(playerId));
    if (idx === -1) return;
    const leaver = _state.players[idx];
    leaver.eliminated = true;
    leaver.tiles.forEach((t) => { t.revealed = true; });
    _state.lastActionMsg = `${leaver.name} 나갔어요.`;

    if (_isHost) {
      const alive = _state.players.filter((p) => !p.eliminated);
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

  return {
    init,
    destroy,
    sendSnapshotTo,
    removePlayer,
    _debug: {
      getState: () => _state,
      computePublicDeduction: (oppIdx, tileIdx) => {
        const viewPlayer = _getActiveViewPlayer();
        const opp = _state.players[oppIdx];
        const d = _computePublicDeduction(opp, tileIdx, viewPlayer);
        return { ...d, possible: [...d.possibleSet] };
      },
      setDemoState: (patch) => {
        clearInterval(_turnTimer);
        clearTimeout(_botTimer);
        if (patch) {
          if (Object.prototype.hasOwnProperty.call(patch, 'aimTarget')) _aimTarget = patch.aimTarget;
          if (Object.prototype.hasOwnProperty.call(patch, 'selectedVal')) _selectedVal = patch.selectedVal;
          const rest = { ...patch };
          delete rest.aimTarget;
          delete rest.selectedVal;
          Object.assign(_state, rest);
        }
        _turnTimeLeft = 17;
        _turnDeadlineMs = Date.now() + 17000;
        _renderStage();
      }
    }
  };
})();
if (typeof window !== 'undefined') window.CodeBreakerGame = CodeBreakerGame;
