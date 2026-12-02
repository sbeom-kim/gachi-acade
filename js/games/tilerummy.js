/**
 * tilerummy.js - 가치아케이드 타일 러미 (Tile Rummy)
 * 2~4인 실시간 P2P 멀티플레이 & 전략 AI 봇 지원 정통 숫자 타일 조합 보드게임
 * - 4색(빨강/파랑/주황/검정) 1~13 각 2세트(104장) + 와일드(★) 2장 = 총 106장
 * - 최초 등록 30점 규칙, 등록 후 자유로운 테이블 분할/재배치/와일드 재활용 완비
 * - PC(드래그앤드롭 + 원클릭) & 모바일(다중 탭 선택 + 원탭 배치/분할) 완벽 대응
 */
const TileRummyGame = (() => {
  'use strict';

  const BOT_NICKNAMES = [
    '민준', '서연', '지훈', '하은', '도윤',
    '수빈', '현우', '예진', '주원', '유진'
  ];

  const COLORS = ['red', 'blue', 'amber', 'black'];
  const COLOR_ORDER = { red: 0, blue: 1, amber: 2, black: 3, joker: 4 };
  const COLOR_NAMES = { red: '빨강', blue: '파랑', amber: '주황', black: '검정', joker: '와일드' };
  const INITIAL_HAND_SIZE = 14;
  const INITIAL_MELD_MIN_POINTS = 30;
  const TURN_SECONDS = 60;

  let _container = null;
  let _onResult = null;
  let _context = null;
  let _myId = 'host';
  let _isHost = false;

  let _state = {
    players: [],       // { id, name, isBot, avatarIcon, avatarColor, tiles: [tileId], hasMelded: false, eliminated: false }
    deck: [],          // 남은 타일 ID 배열
    board: [],         // [{ id: 'm1', tiles: [tileId, ...] }]
    allTilesMap: {},   // tileId -> { id, color, num, isJoker, copy }
    currentTurnIdx: 0,
    phase: 'playing',  // 'playing' | 'gameover'
    winnerId: null,
    consecutivePasses: 0,
    lastActionMsg: '',
    lastPlayedTileIds: [],
    eventSeq: 0,
    roundCount: 1,
    finalScores: null  // [{ id, name, score, remainingCount, isWinner }]
  };

  // 로컬 편집용 턴 드래프트(내 턴에만 활성화 — 모바일/PC 0ms 즉각 반응)
  let _draftActive = false;
  let _draftBaseSeq = -1;
  let _draftBoard = [];          // [{ id, tiles: [tileId] }]
  let _draftHand = [];           // [tileId]
  let _draftHistory = [];        // Undo 스택 [{ board, hand }]
  let _draftOrigBoard = [];      // 턴 시작 시 테이블 스냅샷
  let _draftOrigHandSet = new Set();
  let _draftMeldCounter = 1;

  // 선택 & 정렬 상태
  // selected item: { source: 'hand' | 'board', meldId?: string, tileId: string }
  let _selected = [];
  let _sortMode = 'color';       // 'color' (123 런 찾기) | 'num' (777 그룹 찾기)
  let _dragPayload = null;       // PC HTML5 Drag & Drop용

  let _turnTimer = null;
  let _botTimer = null;
  let _endTimer = null;
  let _turnTimeLeft = TURN_SECONDS;
  let _pendingActionLock = false;
  let _playedEventSeq = 0;

  /* ═══════════════════════════════════════════════════════════════════
     1. 덱 생성 & 완벽한 정통 세트(Group / Run) 검증 엔진
     ═══════════════════════════════════════════════════════════════════ */
  function _buildDeck() {
    const map = {};
    const deck = [];

    COLORS.forEach(color => {
      for (let num = 1; num <= 13; num++) {
        for (let copy = 0; copy < 2; copy++) {
          const id = `${color}_${num}_${copy}`;
          map[id] = { id, color, num, isJoker: false, copy };
          deck.push(id);
        }
      }
    });

    map.joker_0 = { id: 'joker_0', color: 'joker', num: 0, isJoker: true, copy: 0, variant: 'dark' };
    map.joker_1 = { id: 'joker_1', color: 'joker', num: 0, isJoker: true, copy: 1, variant: 'red' };
    deck.push('joker_0', 'joker_1');

    _shuffle(deck);
    return { map, deck };
  }

  function _shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function _cloneBoard(board) {
    return (board || []).map(m => ({ id: m.id, tiles: [...m.tiles] }));
  }

  /**
   * 그룹 검증 (같은 숫자, 서로 다른 색, 3~4장)
   */
  function _checkGroup(tileIds, map) {
    if (!tileIds || tileIds.length < 3 || tileIds.length > 4) return null;
    const metas = tileIds.map(id => map[id]).filter(Boolean);
    if (metas.length !== tileIds.length) return null;

    const normals = metas.filter(m => !m.isJoker);
    if (normals.length === 0) return null; // 와일드는 최대 2장이므로 3장 그룹 불가

    const targetNum = normals[0].num;
    const seenColors = new Set();
    for (const m of normals) {
      if (m.num !== targetNum) return null;
      if (seenColors.has(m.color)) return null;
      seenColors.add(m.color);
    }

    const ordered = [...tileIds].sort((a, b) => {
      const ma = map[a];
      const mb = map[b];
      return (COLOR_ORDER[ma.color] ?? 9) - (COLOR_ORDER[mb.color] ?? 9);
    });

    return {
      valid: true,
      type: 'group',
      points: targetNum * tileIds.length,
      orderedTiles: ordered,
      num: targetNum
    };
  }

  /**
   * 런 검증 (같은 색, 연속 숫자 1~13, 순환 13-1 불가, 3~13장)
   * 1) 현재 배열 순서 그대로 유효하면 그 순서와 점수를 보존
   * 2) 그렇지 않더라도 정렬+와일드 빈칸 채우기로 유효한 런을 만들 수 있으면 최적 순서 반환
   */
  function _checkRunStrictOrder(tileIds, map) {
    if (!tileIds || tileIds.length < 3 || tileIds.length > 13) return null;
    const metas = tileIds.map(id => map[id]).filter(Boolean);
    if (metas.length !== tileIds.length) return null;

    const normals = [];
    for (let i = 0; i < metas.length; i++) {
      if (!metas[i].isJoker) normals.push({ idx: i, meta: metas[i] });
    }
    if (normals.length === 0) return null;

    const color = normals[0].meta.color;
    const base = normals[0].meta.num - normals[0].idx;
    if (base < 1 || base + metas.length - 1 > 13) return null;

    for (const n of normals) {
      if (n.meta.color !== color) return null;
      if (n.meta.num - n.idx !== base) return null;
    }

    // 등차수열 합: base + (base+1) + ... + (base+len-1)
    const len = metas.length;
    const points = (len * (2 * base + len - 1)) / 2;
    return {
      valid: true,
      type: 'run',
      color,
      startNum: base,
      endNum: base + len - 1,
      points,
      orderedTiles: [...tileIds]
    };
  }

  function _checkRunFlexible(tileIds, map) {
    if (!tileIds || tileIds.length < 3 || tileIds.length > 13) return null;

    // 1. 이미 순서가 맞다면 그대로 인정 (예: 사용자가 [★, 4, 5]를 의도한 경우 유지)
    const strict = _checkRunStrictOrder(tileIds, map);
    if (strict) return strict;

    // 2. 무순서 타일을 정렬 + 와일드로 빈칸 채우기
    const metas = tileIds.map(id => map[id]).filter(Boolean);
    if (metas.length !== tileIds.length) return null;

    const normals = metas.filter(m => !m.isJoker);
    const jokers = metas.filter(m => m.isJoker);
    if (normals.length === 0) return null;

    const color = normals[0].color;
    for (const m of normals) {
      if (m.color !== color) return null;
    }

    normals.sort((a, b) => a.num - b.num);
    for (let i = 1; i < normals.length; i++) {
      if (normals[i].num === normals[i - 1].num) return null; // 같은 색 같은 숫자 중복 불가
    }

    let remJokers = jokers.length;
    let jIdx = 0;
    const arranged = [normals[0].id];
    for (let i = 1; i < normals.length; i++) {
      const gap = normals[i].num - normals[i - 1].num - 1;
      if (gap > remJokers) return null;
      for (let g = 0; g < gap; g++) {
        arranged.push(jokers[jIdx++].id);
        remJokers--;
      }
      arranged.push(normals[i].id);
    }

    // 남은 와일드는 높은 점수가 유리하므로 오른쪽(13 이하)에 우선 배치, 남으면 왼쪽(1 이상)에 배치
    let rightNum = normals[normals.length - 1].num;
    let leftNum = normals[0].num;
    while (remJokers > 0) {
      if (rightNum < 13) {
        arranged.push(jokers[jIdx++].id);
        rightNum++;
      } else if (leftNum > 1) {
        arranged.unshift(jokers[jIdx++].id);
        leftNum--;
      } else {
        return null;
      }
      remJokers--;
    }

    return _checkRunStrictOrder(arranged, map);
  }

  function _validateMeld(tileIds, map) {
    const groupRes = _checkGroup(tileIds, map);
    if (groupRes) return groupRes;
    const runRes = _checkRunFlexible(tileIds, map);
    if (runRes) return runRes;
    return { valid: false, type: null, points: 0, orderedTiles: [...(tileIds || [])] };
  }

  /**
   * 턴 확정(Commit) 전체 정통 규칙 검증 (호스트·클라이언트 공용)
   * - 반환: { ok, reason, initialMeldPoints, normalizedBoard, nextHand }
   */
  function _validateTurnCommit(origBoard, origHand, nextBoardRaw, hasMelded, map) {
    const cleanBoard = (nextBoardRaw || [])
      .filter(m => m && Array.isArray(m.tiles) && m.tiles.length > 0)
      .map((m, idx) => ({ id: m.id || `m_${idx}_${Date.now()}`, tiles: [...m.tiles] }));

    const origBoardIds = new Set();
    (origBoard || []).forEach(m => m.tiles.forEach(tid => origBoardIds.add(tid)));
    const origHandSet = new Set(origHand || []);

    // 1. 타일 중복 및 출처(테이블+내 랙) 검증
    const nextBoardIds = new Set();
    for (const m of cleanBoard) {
      for (const tid of m.tiles) {
        if (!map[tid]) return { ok: false, reason: '알 수 없는 타일이 포함되어 있습니다.' };
        if (nextBoardIds.has(tid)) return { ok: false, reason: '중복된 타일이 감지되었습니다.' };
        if (!origBoardIds.has(tid) && !origHandSet.has(tid)) {
          return { ok: false, reason: '보유하지 않은 타일을 사용할 수 없습니다.' };
        }
        nextBoardIds.add(tid);
      }
    }

    // 2. 기존 테이블 타일 유실(랙으로 훔치기) 금지
    for (const tid of origBoardIds) {
      if (!nextBoardIds.has(tid)) {
        return { ok: false, reason: '테이블에 있던 타일은 모두 테이블 위에 남아 있어야 합니다.' };
      }
    }

    // 3. 최소 1장 이상 내 랙에서 내려놓았는지 확인
    const playedIds = [];
    for (const tid of nextBoardIds) {
      if (origHandSet.has(tid)) playedIds.push(tid);
    }
    if (playedIds.length === 0) {
      return { ok: false, reason: '내 타일을 최소 1장 이상 내려놓아야 합니다.' };
    }

    // 4. 테이블 위 모든 세트 유효성 검사 및 자동 정렬 정규화
    const normalizedBoard = [];
    let invalidCount = 0;
    for (const m of cleanBoard) {
      const res = _validateMeld(m.tiles, map);
      if (!res.valid) {
        invalidCount++;
      }
      normalizedBoard.push({
        id: m.id,
        tiles: res.valid ? res.orderedTiles : [...m.tiles],
        _points: res.points,
        _valid: res.valid
      });
    }
    if (invalidCount > 0) {
      return { ok: false, reason: `규칙에 맞지 않는 세트가 ${invalidCount}개 있습니다. (3장 이상 그룹/런)` };
    }

    // 5. 최초 등록(30점 규칙) 전용 검증
    let initialMeldPoints = 0;
    if (!hasMelded) {
      // 최초 등록 전에는 기존 테이블 세트를 수정/분할/혼합할 수 없음
      const origMultiset = (origBoard || [])
        .map(m => [...m.tiles].sort().join(','))
        .sort();

      const untouchedOrig = [];
      const pureNewMelds = [];

      for (const nm of normalizedBoard) {
        const hasAnyHand = nm.tiles.some(tid => origHandSet.has(tid));
        const hasAnyOrig = nm.tiles.some(tid => origBoardIds.has(tid));
        if (hasAnyHand && hasAnyOrig) {
          return { ok: false, reason: '최초 등록(30점 이상) 전에는 기존 테이블 세트에 붙일 수 없습니다.' };
        }
        if (hasAnyOrig) {
          untouchedOrig.push([...nm.tiles].sort().join(','));
        } else {
          pureNewMelds.push(nm);
        }
      }

      untouchedOrig.sort();
      if (untouchedOrig.length !== origMultiset.length ||
          untouchedOrig.some((sig, i) => sig !== origMultiset[i])) {
        return { ok: false, reason: '최초 등록 전에는 기존 테이블 세트를 변경할 수 없습니다.' };
      }

      initialMeldPoints = pureNewMelds.reduce((sum, m) => sum + (m._points || 0), 0);
      if (initialMeldPoints < INITIAL_MELD_MIN_POINTS) {
        return {
          ok: false,
          reason: `최초 등록은 내 타일 합계 ${INITIAL_MELD_MIN_POINTS}점 이상이어야 합니다. (현재 ${initialMeldPoints}점)`,
          initialMeldPoints
        };
      }
    }

    const playedSet = new Set(playedIds);
    const nextHand = (origHand || []).filter(tid => !playedSet.has(tid));

    return {
      ok: true,
      reason: '',
      initialMeldPoints,
      playedIds,
      normalizedBoard: normalizedBoard.map(m => ({ id: m.id, tiles: m.tiles })),
      nextHand
    };
  }

  function _calcHandPenaltyPoints(tileIds, map) {
    return (tileIds || []).reduce((sum, id) => {
      const m = map[id];
      if (!m) return sum;
      return sum + (m.isJoker ? 30 : m.num);
    }, 0);
  }

  function _sortTileIds(tileIds, mode, map) {
    return [...(tileIds || [])].sort((a, b) => {
      const ma = map[a];
      const mb = map[b];
      if (!ma || !mb) return 0;
      if (ma.isJoker !== mb.isJoker) return ma.isJoker ? 1 : -1;
      if (mode === 'num') {
        if (ma.num !== mb.num) return ma.num - mb.num;
        if (ma.color !== mb.color) return COLOR_ORDER[ma.color] - COLOR_ORDER[mb.color];
        return ma.copy - mb.copy;
      }
      // mode === 'color' (123 런 찾기)
      if (ma.color !== mb.color) return COLOR_ORDER[ma.color] - COLOR_ORDER[mb.color];
      if (ma.num !== mb.num) return ma.num - mb.num;
      return ma.copy - mb.copy;
    });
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

    _pendingActionLock = false;
    _playedEventSeq = 0;
    _selected = [];
    _dragPayload = null;
    _draftActive = false;
    _draftBaseSeq = -1;
    _draftHistory = [];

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
        hasMelded: false,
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
    _selected = [];
    _dragPayload = null;
    _draftActive = false;
    _playedEventSeq = 0;
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
    }
    if (_container) _container.innerHTML = '';
  }

  function _setupInitialDeal() {
    const { map, deck } = _buildDeck();
    _state.allTilesMap = map;
    _state.deck = deck;
    _state.board = [];
    _state.winnerId = null;
    _state.finalScores = null;
    _state.consecutivePasses = 0;
    _state.roundCount = 1;
    _state.phase = 'playing';
    _state.lastPlayedTileIds = [];

    _state.players.forEach(p => {
      p.tiles = [];
      p.hasMelded = false;
      p.eliminated = false;
      for (let i = 0; i < INITIAL_HAND_SIZE; i++) {
        if (_state.deck.length > 0) p.tiles.push(_state.deck.pop());
      }
      p.tiles = _sortTileIds(p.tiles, 'color', map);
    });

    _state.currentTurnIdx = Math.floor(Math.random() * _state.players.length);
    _state.lastActionMsg = `${_state.players[_state.currentTurnIdx].name} 님부터 시작합니다! (최초 등록 30점 이상)`;
    _state.eventSeq = (_state.eventSeq || 0) + 1;

    if (window.Sound && typeof Sound.playHwatuDeal === 'function') {
      Sound.playHwatuDeal();
    }

    _syncAndRender();
    _startTurnTimer();
  }

  /* ═══════════════════════════════════════════════════════════════════
     3. 호스트 권위 액션 처리
     ═══════════════════════════════════════════════════════════════════ */
  function _handleAction(payload, actorId) {
    if (!_isHost || !payload || _state.phase === 'gameover') return;
    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer || String(curPlayer.id) !== String(actorId)) return;

    const act = payload.action;

    // 1. 턴 확정 (타일 내려놓기 / 테이블 재배치)
    if (act === 'commit_turn') {
      const check = _validateTurnCommit(
        _state.board,
        curPlayer.tiles,
        payload.board,
        curPlayer.hasMelded,
        _state.allTilesMap
      );
      if (!check.ok) {
        // 호스트 검증 실패 시 현재 정상 상태 재동기화
        _syncAndRender();
        return;
      }

      clearInterval(_turnTimer);
      clearTimeout(_botTimer);

      const wasFirstMeld = !curPlayer.hasMelded;
      _state.board = check.normalizedBoard;
      curPlayer.tiles = _sortTileIds(check.nextHand, 'color', _state.allTilesMap);
      curPlayer.hasMelded = true;
      _state.consecutivePasses = 0;
      _state.lastPlayedTileIds = check.playedIds;

      if (wasFirstMeld) {
        _state.lastActionMsg = `${curPlayer.name} 님이 ${check.initialMeldPoints}점으로 최초 등록 완료! (${check.playedIds.length}장 배치)`;
      } else {
        _state.lastActionMsg = `${curPlayer.name} 님이 타일 ${check.playedIds.length}장을 내려놓았습니다.`;
      }

      if (window.Sound) {
        if (wasFirstMeld && typeof Sound.playDing === 'function') Sound.playDing();
        else if (typeof Sound.playStone === 'function') Sound.playStone();
      }

      if (curPlayer.tiles.length === 0) {
        _finishGame(curPlayer, 'empty_hand');
        return;
      }

      _advanceTurn();
      return;
    }

    // 2. 타일 뽑기 / 패스 (또는 타임아웃 페널티)
    if (act === 'draw_pass' || act === 'timeout_penalty') {
      clearInterval(_turnTimer);
      clearTimeout(_botTimer);

      const drawCount = act === 'timeout_penalty' ? (payload.penaltyCount || 1) : 1;
      const drawn = [];
      for (let i = 0; i < drawCount; i++) {
        if (_state.deck.length > 0) {
          const tid = _state.deck.pop();
          curPlayer.tiles.push(tid);
          drawn.push(tid);
        }
      }
      curPlayer.tiles = _sortTileIds(curPlayer.tiles, 'color', _state.allTilesMap);
      _state.lastPlayedTileIds = [];

      if (drawn.length > 0) {
        _state.consecutivePasses = 0;
        if (act === 'timeout_penalty') {
          _state.lastActionMsg = `${curPlayer.name} 님 시간 초과! 페널티 타일 ${drawn.length}장을 받았습니다.`;
        } else {
          _state.lastActionMsg = `${curPlayer.name} 님이 타일 1장을 뽑고 턴을 넘겼습니다.`;
        }
        if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();
      } else {
        _state.consecutivePasses = (_state.consecutivePasses || 0) + 1;
        _state.lastActionMsg = `${curPlayer.name} 님이 패스했습니다. (남은 타일 없음)`;
        if (window.Sound && typeof Sound.playPieceMove === 'function') Sound.playPieceMove();

        const aliveCount = _state.players.filter(p => !p.eliminated).length;
        if (_state.consecutivePasses >= aliveCount) {
          _finishGame(null, 'deck_exhausted');
          return;
        }
      }

      _advanceTurn();
    }
  }

  function _advanceTurn() {
    _state.roundCount++;
    _state.eventSeq = (_state.eventSeq || 0) + 1;
    const len = _state.players.length;
    for (let i = 1; i <= len; i++) {
      const idx = (_state.currentTurnIdx + i) % len;
      if (!_state.players[idx].eliminated) {
        _state.currentTurnIdx = idx;
        break;
      }
    }
    _syncAndRender();
    _startTurnTimer();
  }

  function _finishGame(directWinner, reason) {
    clearInterval(_turnTimer);
    clearTimeout(_botTimer);
    _state.phase = 'gameover';
    _state.eventSeq = (_state.eventSeq || 0) + 1;

    const activePlayers = _state.players.filter(p => !p.eliminated);
    const scoreRows = _state.players.map(p => ({
      id: p.id,
      name: p.name,
      score: p.eliminated ? 999 : _calcHandPenaltyPoints(p.tiles, _state.allTilesMap),
      remainingCount: p.tiles.length,
      eliminated: !!p.eliminated,
      isWinner: false
    }));

    let winner = directWinner;
    if (!winner && activePlayers.length > 0) {
      const sorted = [...activePlayers].sort((a, b) => {
        const sa = _calcHandPenaltyPoints(a.tiles, _state.allTilesMap);
        const sb = _calcHandPenaltyPoints(b.tiles, _state.allTilesMap);
        if (sa !== sb) return sa - sb;
        return a.tiles.length - b.tiles.length;
      });
      winner = sorted[0];
    }

    _state.winnerId = winner ? winner.id : null;
    scoreRows.forEach(r => {
      if (winner && String(r.id) === String(winner.id)) r.isWinner = true;
    });
    scoreRows.sort((a, b) => (a.isWinner ? -1 : b.isWinner ? 1 : a.score - b.score));
    _state.finalScores = scoreRows;

    if (winner) {
      if (reason === 'empty_hand') {
        _state.lastActionMsg = `🎉 ${winner.name} 님이 모든 타일을 털고 승리했습니다!`;
      } else if (reason === 'deck_exhausted') {
        const wRow = scoreRows.find(r => r.isWinner);
        _state.lastActionMsg = `🏆 덱 소진 정산! 최소 점수(${wRow ? wRow.score : 0}점)로 ${winner.name} 님 승리!`;
      } else {
        _state.lastActionMsg = `🎉 ${winner.name} 님이 승리했습니다!`;
      }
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
      }, 2800);
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     4. 턴 타이머 & 전략 AI 봇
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
      const delay = 950 + Math.random() * 800;
      _botTimer = setTimeout(() => _executeBotTurn(curPlayer), delay);
      return;
    }

    _turnTimer = setInterval(() => {
      _turnTimeLeft--;
      _updateTurnHud();
      if (_turnTimeLeft <= 0) {
        clearInterval(_turnTimer);
        if (_isHost) {
          const penalty = _isDraftDirtyForCurrent() ? 3 : 1;
          _resetDraftToBase(false);
          _handleAction({ action: 'timeout_penalty', penaltyCount: penalty }, curPlayer.id);
        } else if (String(curPlayer.id) === _myId) {
          const penalty = _isDraftDirtyForCurrent() ? 3 : 1;
          _resetDraftToBase(false);
          _dispatchAction({ action: 'timeout_penalty', penaltyCount: penalty });
        }
      }
    }, 1000);
  }

  function _isDraftDirtyForCurrent() {
    if (!_draftActive) return false;
    return _draftHistory.length > 0;
  }

  /**
   * 봇 AI: 정통 룰 준수 조합 탐색
   * 1) 손패에서 최대 점수/최대 장수의 겹치지 않는 세트 조합 탐색
   * 2) 최초 등록 전: 합계 >= 30점이면 등록, 아니면 드로우
   * 3) 최초 등록 후: 새 세트 배치 + 기존 세트 확장(앞/뒤/4번째 색) + 기존 4장 이상 세트에서 1장 떼어내 조합
   */
  function _executeBotTurn(bot) {
    if (_state.phase === 'gameover') return;
    const map = _state.allTilesMap;

    if (!bot.hasMelded) {
      const bestPlan = _findBestHandMelds(bot.tiles, map, true);
      if (bestPlan && bestPlan.totalPoints >= INITIAL_MELD_MIN_POINTS && bestPlan.melds.length > 0) {
        const nextBoard = _cloneBoard(_state.board);
        bestPlan.melds.forEach((mTiles, idx) => {
          nextBoard.push({ id: `bm_${Date.now()}_${idx}`, tiles: mTiles });
        });
        _handleAction({ action: 'commit_turn', board: nextBoard }, bot.id);
      } else {
        _handleAction({ action: 'draw_pass' }, bot.id);
      }
      return;
    }

    // 이미 최초 등록을 마친 봇: 다단계 Greedy 플레이
    let workBoard = _cloneBoard(_state.board);
    let workHand = [...bot.tiles];
    let playedAny = false;

    // Step 1: 손패만으로 만들 수 있는 새 세트 전부 내기
    const handPlan = _findBestHandMelds(workHand, map, false);
    if (handPlan && handPlan.melds.length > 0) {
      const used = new Set();
      handPlan.melds.forEach((mTiles, idx) => {
        workBoard.push({ id: `bm_${Date.now()}_${idx}`, tiles: mTiles });
        mTiles.forEach(id => used.add(id));
      });
      workHand = workHand.filter(id => !used.has(id));
      playedAny = true;
    }

    // Step 2: 기존 테이블 세트에 손패 타일 반복 확장 (연속으로 붙일 수 있는 것 전부 붙임)
    let extended = true;
    while (extended && workHand.length > 0) {
      extended = false;
      for (let hi = 0; hi < workHand.length; hi++) {
        const tid = workHand[hi];
        let placed = false;
        for (let bi = 0; bi < workBoard.length; bi++) {
          const candidate = [...workBoard[bi].tiles, tid];
          const res = _validateMeld(candidate, map);
          if (res.valid) {
            workBoard[bi].tiles = res.orderedTiles;
            workHand.splice(hi, 1);
            playedAny = true;
            extended = true;
            placed = true;
            break;
          }
        }
        if (placed) break;
      }
    }

    // Step 3: 4장 이상인 기존 세트 끝/여유 타일 1장을 빌려 내 손패 2장과 새 세트 구성
    if (workHand.length >= 2) {
      let borrowed = true;
      while (borrowed && workHand.length >= 2) {
        borrowed = false;
        for (let bi = 0; bi < workBoard.length && !borrowed; bi++) {
          const meld = workBoard[bi];
          if (meld.tiles.length < 4) continue;

          // 빼도 유효한 타일 후보 찾기 (그룹은 아무거나 1장, 런은 맨 앞/뒤)
          for (let ti = 0; ti < meld.tiles.length && !borrowed; ti++) {
            const spareId = meld.tiles[ti];
            const remMeld = meld.tiles.filter((_, idx) => idx !== ti);
            const remCheck = _validateMeld(remMeld, map);
            if (!remCheck.valid) continue;

            // spareId + 내 손패 2장으로 유효한 3장 세트 만들기 시도
            for (let a = 0; a < workHand.length && !borrowed; a++) {
              for (let b = a + 1; b < workHand.length && !borrowed; b++) {
                const triple = [spareId, workHand[a], workHand[b]];
                const tCheck = _validateMeld(triple, map);
                if (tCheck.valid) {
                  workBoard[bi].tiles = remCheck.orderedTiles;
                  workBoard.push({ id: `bm_sp_${Date.now()}_${bi}`, tiles: tCheck.orderedTiles });
                  const rmSet = new Set([workHand[a], workHand[b]]);
                  workHand = workHand.filter(id => !rmSet.has(id));
                  playedAny = true;
                  borrowed = true;
                }
              }
            }
          }
        }
      }
    }

    if (playedAny) {
      const check = _validateTurnCommit(_state.board, bot.tiles, workBoard, true, map);
      if (check.ok) {
        _handleAction({ action: 'commit_turn', board: check.normalizedBoard }, bot.id);
        return;
      }
    }

    _handleAction({ action: 'draw_pass' }, bot.id);
  }

  function _findBestHandMelds(handIds, map, prioritizePoints) {
    const candidates = _generateCandidateMelds(handIds, map);
    if (candidates.length === 0) return { melds: [], totalPoints: 0, totalCount: 0 };

    // 후보 수 상한 관리 (높은 점수/많은 장수 우선 정렬 후 백트래킹)
    candidates.sort((a, b) => prioritizePoints
      ? (b.points - a.points || b.tiles.length - a.tiles.length)
      : (b.tiles.length - a.tiles.length || b.points - a.points));
    const pruned = candidates.slice(0, 64);

    let best = { melds: [], totalPoints: 0, totalCount: 0 };
    const used = new Set();
    const curMelds = [];
    let nodes = 0;

    function dfs(startIdx, pts, cnt) {
      if (++nodes > 2400) return;
      const isBetter = prioritizePoints
        ? (pts > best.totalPoints || (pts === best.totalPoints && cnt > best.totalCount))
        : (cnt > best.totalCount || (cnt === best.totalCount && pts > best.totalPoints));
      if (isBetter) {
        best = { melds: curMelds.map(m => [...m]), totalPoints: pts, totalCount: cnt };
      }

      for (let i = startIdx; i < pruned.length; i++) {
        const cand = pruned[i];
        let conflict = false;
        for (const id of cand.tiles) {
          if (used.has(id)) { conflict = true; break; }
        }
        if (conflict) continue;

        cand.tiles.forEach(id => used.add(id));
        curMelds.push(cand.tiles);
        dfs(i + 1, pts + cand.points, cnt + cand.tiles.length);
        curMelds.pop();
        cand.tiles.forEach(id => used.delete(id));
      }
    }

    dfs(0, 0, 0);
    return best;
  }

  function _generateCandidateMelds(handIds, map) {
    const results = [];
    const seenSig = new Set();
    const jokers = handIds.filter(id => map[id] && map[id].isJoker);
    const normals = handIds.filter(id => map[id] && !map[id].isJoker);

    function addIfValid(ids) {
      const res = _validateMeld(ids, map);
      if (!res.valid) return;
      const sig = [...res.orderedTiles].sort().join('|');
      if (seenSig.has(sig)) return;
      seenSig.add(sig);
      results.push({ tiles: res.orderedTiles, points: res.points });
    }

    // 1. 그룹 후보 (숫자별 서로 다른 색 2~4장 + 와일드 보완)
    const byNum = {};
    normals.forEach(id => {
      const m = map[id];
      if (!byNum[m.num]) byNum[m.num] = {};
      if (!byNum[m.num][m.color]) byNum[m.num][m.color] = id;
    });

    Object.values(byNum).forEach(colorMap => {
      const uniqueIds = Object.values(colorMap);
      const n = uniqueIds.length;
      if (n >= 4) addIfValid(uniqueIds);
      if (n >= 3) {
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            for (let k = j + 1; k < n; k++) {
              addIfValid([uniqueIds[i], uniqueIds[j], uniqueIds[k]]);
            }
          }
        }
      }
      if (n >= 2 && jokers.length >= 1) {
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            addIfValid([uniqueIds[i], uniqueIds[j], jokers[0]]);
          }
        }
      }
    });

    // 2. 런 후보 (색상별 연속 숫자 구간 + 와일드 0~1장)
    const byColor = {};
    normals.forEach(id => {
      const m = map[id];
      if (!byColor[m.color]) byColor[m.color] = {};
      if (!byColor[m.color][m.num]) byColor[m.color][m.num] = id;
    });

    Object.values(byColor).forEach(numMap => {
      for (let start = 1; start <= 11; start++) {
        const seq = [];
        let missing = 0;
        let usedJokers = 0;
        for (let num = start; num <= 13; num++) {
          if (numMap[num]) {
            seq.push(numMap[num]);
          } else if (usedJokers < jokers.length) {
            seq.push(jokers[usedJokers++]);
            missing++;
          } else {
            break;
          }
          if (seq.length >= 3 && seq.length - missing >= 2) {
            addIfValid(seq);
          }
        }
      }
    });

    return results;
  }

  /* ═══════════════════════════════════════════════════════════════════
     5. 로컬 턴 드래프트 편집기 (모바일 원탭 + PC 드래그앤드롭 공용)
     ═══════════════════════════════════════════════════════════════════ */
  function _ensureLocalDraft() {
    const curPlayer = _state.players[_state.currentTurnIdx];
    const isMyTurn = _state.phase === 'playing' && curPlayer && String(curPlayer.id) === _myId;

    if (!isMyTurn) {
      _draftActive = false;
      _selected = [];
      return;
    }

    if (!_draftActive || _draftBaseSeq !== _state.eventSeq) {
      _draftActive = true;
      _draftBaseSeq = _state.eventSeq;
      _draftBoard = _cloneBoard(_state.board);
      _draftHand = _sortTileIds(curPlayer.tiles, _sortMode, _state.allTilesMap);
      _draftOrigBoard = _cloneBoard(_state.board);
      _draftOrigHandSet = new Set(curPlayer.tiles);
      _draftHistory = [];
      _selected = [];
    }
  }

  function _pushUndoSnapshot() {
    _draftHistory.push({
      board: _cloneBoard(_draftBoard),
      hand: [..._draftHand]
    });
    if (_draftHistory.length > 40) _draftHistory.shift();
  }

  function _undoDraft() {
    if (!_draftActive || _draftHistory.length === 0) return;
    const prev = _draftHistory.pop();
    _draftBoard = prev.board;
    _draftHand = prev.hand;
    _selected = [];
    if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();
    _renderBoardAndRack();
  }

  function _resetDraftToBase(rerender = true) {
    if (!_draftActive) return;
    _draftBoard = _cloneBoard(_draftOrigBoard);
    _draftHand = _sortTileIds([..._draftOrigHandSet], _sortMode, _state.allTilesMap);
    _draftHistory = [];
    _selected = [];
    if (rerender) {
      if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();
      _renderBoardAndRack();
    }
  }

  function _getMyPlayer() {
    return _state.players.find(p => String(p.id) === _myId) || _state.players[0];
  }

  function _isTileSelected(tileId) {
    return _selected.some(s => s.tileId === tileId);
  }

  function _toggleTileSelection(source, tileId, meldId) {
    if (!_draftActive || _pendingActionLock) return;
    const me = _getMyPlayer();

    // 최초 등록 전에는 기존 테이블 타일을 선택/수정할 수 없음 (이번 턴 내가 새로 올린 타일은 선택 가능!)
    if (source === 'board' && me && !me.hasMelded) {
      const meld = _draftBoard.find(m => m.id === meldId);
      const isOrigTile = !_draftOrigHandSet.has(tileId);
      if (isOrigTile || (meld && meld.tiles.some(id => !_draftOrigHandSet.has(id)))) {
        _showInlineHint('최초 등록(30점) 전에는 내 타일로 새 세트만 만들 수 있어요!');
        return;
      }
    }

    const idx = _selected.findIndex(s => s.tileId === tileId);
    if (idx >= 0) {
      _selected.splice(idx, 1);
    } else {
      _selected.push({ source, tileId, meldId: meldId || null });
    }
    if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();
    _renderBoardAndRack();
  }

  function _removeTileFromDraft(tileId) {
    const hIdx = _draftHand.indexOf(tileId);
    if (hIdx >= 0) {
      _draftHand.splice(hIdx, 1);
      return;
    }
    for (let i = _draftBoard.length - 1; i >= 0; i--) {
      const tIdx = _draftBoard[i].tiles.indexOf(tileId);
      if (tIdx >= 0) {
        _draftBoard[i].tiles.splice(tIdx, 1);
        if (_draftBoard[i].tiles.length === 0) {
          _draftBoard.splice(i, 1);
        }
        return;
      }
    }
  }

  function _autoSortMeldIfValid(meld) {
    const res = _validateMeld(meld.tiles, _state.allTilesMap);
    if (res.valid) {
      meld.tiles = res.orderedTiles;
    }
  }

  /**
   * 선택된 타일들(또는 드래그 타일)로 새 세트 생성
   */
  function _createMeldFromTiles(tileIds) {
    if (!_draftActive || !tileIds || tileIds.length === 0) return;
    _pushUndoSnapshot();
    const unique = [...new Set(tileIds)];
    unique.forEach(tid => _removeTileFromDraft(tid));
    const newMeld = {
      id: `dm_${Date.now()}_${_draftMeldCounter++}`,
      tiles: unique
    };
    _autoSortMeldIfValid(newMeld);
    _draftBoard.push(newMeld);
    _selected = [];
    if (window.Sound && typeof Sound.playStone === 'function') Sound.playStone();
    _renderBoardAndRack();
  }

  /**
   * 선택된 타일들(또는 드래그 타일)을 기존 테이블 세트에 추가
   */
  function _addTilesToMeld(targetMeldId, tileIds, insertSide) {
    if (!_draftActive || !tileIds || tileIds.length === 0) return;
    const me = _getMyPlayer();
    const targetMeld = _draftBoard.find(m => m.id === targetMeldId);
    if (!targetMeld) return;

    // 최초 등록 전에는 기존 테이블 세트에 덧붙이기 금지
    if (me && !me.hasMelded && targetMeld.tiles.some(tid => !_draftOrigHandSet.has(tid))) {
      _showInlineHint('최초 등록(30점) 완료 후에 기존 테이블 세트에 붙일 수 있어요!');
      return;
    }

    const unique = [...new Set(tileIds)].filter(tid => !targetMeld.tiles.includes(tid));
    if (unique.length === 0) {
      _selected = [];
      _renderBoardAndRack();
      return;
    }

    _pushUndoSnapshot();
    unique.forEach(tid => _removeTileFromDraft(tid));

    // 원본 targetMeld 다시 조회 (동일 세트 이동 시 삭제 방지)
    const dest = _draftBoard.find(m => m.id === targetMeldId);
    if (!dest) {
      _draftBoard.push({ id: targetMeldId, tiles: unique });
    } else {
      if (insertSide === 'left') {
        dest.tiles = [...unique, ...dest.tiles];
      } else {
        dest.tiles = [...dest.tiles, ...unique];
      }
      _autoSortMeldIfValid(dest);
    }

    _selected = [];
    if (window.Sound && typeof Sound.playStone === 'function') Sound.playStone();
    _renderBoardAndRack();
  }

  /**
   * 선택된 타일이 속한 테이블 세트를 그 지점에서 두 세트로 깔끔하게 분할 (Split)
   */
  function _splitSelectedMeld() {
    if (!_draftActive || _selected.length !== 1 || _selected[0].source !== 'board') return;
    const me = _getMyPlayer();
    if (me && !me.hasMelded) {
      _showInlineHint('최초 등록(30점) 이후부터 테이블 세트를 분할할 수 있어요!');
      return;
    }

    const { meldId, tileId } = _selected[0];
    const mIdx = _draftBoard.findIndex(m => m.id === meldId);
    if (mIdx < 0) return;
    const meld = _draftBoard[mIdx];
    const pos = meld.tiles.indexOf(tileId);
    if (meld.tiles.length < 2) return;

    // 맨 첫 타일을 선택했으면 [0] / [1..]로, 그 외엔 [0..pos-1] / [pos..]로 분할
    const splitAt = pos === 0 ? 1 : pos;
    const leftTiles = meld.tiles.slice(0, splitAt);
    const rightTiles = meld.tiles.slice(splitAt);
    if (leftTiles.length === 0 || rightTiles.length === 0) return;

    _pushUndoSnapshot();
    _draftBoard.splice(
      mIdx,
      1,
      { id: meld.id, tiles: leftTiles },
      { id: `dm_sp_${Date.now()}_${_draftMeldCounter++}`, tiles: rightTiles }
    );
    _selected = [];
    if (window.Sound && typeof Sound.playPieceMove === 'function') Sound.playPieceMove();
    _renderBoardAndRack();
  }

  /**
   * 이번 턴 내가 내렸던 타일을 내 랙으로 되돌리기
   */
  function _returnSelectedToHand(explicitIds) {
    if (!_draftActive) return;
    const ids = explicitIds || _selected.filter(s => s.source === 'board').map(s => s.tileId);
    const returnable = ids.filter(tid => _draftOrigHandSet.has(tid));
    if (returnable.length === 0) {
      _showInlineHint('원래 테이블에 있던 타일은 내 랙으로 가져올 수 없어요!');
      return;
    }

    _pushUndoSnapshot();
    returnable.forEach(tid => {
      _removeTileFromDraft(tid);
      if (!_draftHand.includes(tid)) _draftHand.push(tid);
    });
    _draftHand = _sortTileIds(_draftHand, _sortMode, _state.allTilesMap);
    _selected = [];
    if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();
    _renderBoardAndRack();
  }

  function _showInlineHint(msg) {
    const banner = document.getElementById('tr-log-banner');
    if (banner) {
      banner.textContent = msg;
      banner.classList.remove('is-shake');
      void banner.offsetWidth;
      banner.classList.add('is-shake');
    }
    if (window.Sound && typeof Sound.playError === 'function') Sound.playError();
  }

  /* ═══════════════════════════════════════════════════════════════════
     6. UI 셸 & 렌더링 (모바일 + PC 최적화)
     ═══════════════════════════════════════════════════════════════════ */
  function _renderShell() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="tilerummy-wrap">
        <!-- 상단 통일 HUD 바 -->
        <div class="tilerummy-hud-bar game-hud-bar">
          <div class="turn-indicator" id="tr-turn-indicator">
            <span class="turn-label" id="tr-turn-label">
              <i class="fa-solid fa-layer-group"></i>
              <span id="tr-turn-text">준비 중...</span>
            </span>
          </div>
          <div class="game-hud-group">
            <span class="game-hud-pill is-neutral" id="tr-deck-pill">남은 타일: 0</span>
            <span class="game-hud-pill is-accent" id="tr-meld-pill">30점 등록 전</span>
            <button type="button" class="btn-hud-action" id="btn-tr-rules">
              <i class="fa-solid fa-book-open"></i> <span>규칙</span>
            </button>
          </div>
        </div>

        <!-- 메인 게임 테이블 카드 -->
        <div class="tilerummy-board card">
          <!-- 참가자 상태 바 -->
          <div class="tr-players-bar" id="tr-players-bar"></div>

          <!-- 중앙 타일 테이블 (공용 세트 영역) -->
          <div class="tr-table-zone" id="tr-table-zone">
            <div class="tr-table-header">
              <span class="tr-table-title"><i class="fa-solid fa-table-cells-large"></i> 공용 테이블</span>
              <span class="tr-table-hint" id="tr-table-hint">세트를 누르면 선택한 타일이 합쳐집니다</span>
            </div>
            <div class="tr-melds-area" id="tr-melds-area"></div>
          </div>

          <!-- 안내 배너 & 턴 조작 툴바 -->
          <div class="tr-control-bar">
            <div class="tr-log-banner" id="tr-log-banner">타일을 배분하는 중입니다...</div>
            <div class="tr-action-row" id="tr-action-row"></div>
          </div>

          <!-- 내 타일 랙 -->
          <div class="tr-my-rack-card" id="tr-my-rack-card">
            <div class="tr-my-rack-header">
              <span class="tr-my-rack-title" id="tr-my-rack-title">
                <i class="fa-solid fa-hand"></i> 내 타일 (<span id="tr-my-count">0</span>장)
              </span>
              <div class="tr-rack-tools">
                <button type="button" class="tr-sort-btn active" id="btn-tr-sort-color" title="색상·연속 숫자별 정렬">
                  <i class="fa-solid fa-arrow-down-1-9"></i> 123
                </button>
                <button type="button" class="tr-sort-btn" id="btn-tr-sort-num" title="같은 숫자별 정렬">
                  <i class="fa-solid fa-grip"></i> 777
                </button>
              </div>
            </div>
            <div class="tr-my-tiles-row" id="tr-my-tiles-row"></div>
          </div>
        </div>

        <!-- 규칙 안내 모달 -->
        <div class="tr-rules-modal hidden" id="tr-rules-modal">
          <div class="tr-rules-content card">
            <div class="tr-rules-header">
              <span><i class="fa-solid fa-layer-group" style="color:var(--green);"></i> 타일 러미 규칙</span>
              <button type="button" class="btn-icon sm" id="btn-close-tr-rules"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="tr-rules-body">
              <p><strong>1. 세트 만들기 (최소 3장)</strong>: <strong>그룹</strong>(같은 숫자·서로 다른 색 3~4장) 또는 <strong>런</strong>(같은 색 연속 숫자 3장 이상, 13→1 순환 불가)으로 조합합니다.</p>
              <p><strong>2. 최초 등록 (30점 규칙)</strong>: 처음 타일을 낼 때는 <strong>내 타일만으로 합계 30점 이상</strong>을 한 번에 등록해야 합니다. 등록 전에는 테이블 위 기존 세트를 건드릴 수 없습니다.</p>
              <p><strong>3. 테이블 자유 재배열</strong>: 최초 등록 후에는 기존 세트에 타일을 붙이거나 <strong>분할(쪼개기)</strong>, <strong>와일드(★) 교체</strong> 등 자유롭게 재배열할 수 있습니다. (단, 턴 완료 시 모든 세트가 유효해야 하며 테이블 타일을 랙으로 가져갈 수 없습니다)</p>
              <p><strong>4. PC & 모바일 간편 조작</strong>: 타일을 <strong>탭(클릭)</strong>해 여러 장 선택한 뒤 <strong>+ 새 세트</strong>를 누르거나 기존 세트를 탭해 바로 합치세요. PC에서는 마우스 <strong>드래그 앤 드롭</strong>도 지원합니다.</p>
              <p><strong>5. 승리 및 페널티</strong>: 내 타일을 모두 털면 즉시 승리! 덱이 소진되면 남은 점수(★=30점)가 가장 적은 사람이 이깁니다. 60초 시간 초과 시 테이블은 원복되고 페널티 타일(최대 3장)을 받습니다.</p>
            </div>
          </div>
        </div>
      </div>
    `;

    // 정렬 버튼
    const btnColor = document.getElementById('btn-tr-sort-color');
    const btnNum = document.getElementById('btn-tr-sort-num');
    if (btnColor) {
      btnColor.addEventListener('click', () => {
        _sortMode = 'color';
        if (_draftActive) _draftHand = _sortTileIds(_draftHand, _sortMode, _state.allTilesMap);
        _updateSortButtons();
        _renderBoardAndRack();
      });
    }
    if (btnNum) {
      btnNum.addEventListener('click', () => {
        _sortMode = 'num';
        if (_draftActive) _draftHand = _sortTileIds(_draftHand, _sortMode, _state.allTilesMap);
        _updateSortButtons();
        _renderBoardAndRack();
      });
    }

    // 규칙 모달
    const rulesBtn = document.getElementById('btn-tr-rules');
    const rulesModal = document.getElementById('tr-rules-modal');
    const closeRules = document.getElementById('btn-close-tr-rules');
    if (rulesBtn && rulesModal) {
      rulesBtn.addEventListener('click', () => rulesModal.classList.remove('hidden'));
      rulesModal.addEventListener('click', (e) => {
        if (e.target === rulesModal) rulesModal.classList.add('hidden');
      });
    }
    if (closeRules && rulesModal) {
      closeRules.addEventListener('click', () => rulesModal.classList.add('hidden'));
    }

    // PC 드래그앤드롭: 테이블 빈 공간에 드롭 -> 새 세트 생성
    const meldsArea = document.getElementById('tr-melds-area');
    if (meldsArea) {
      meldsArea.addEventListener('dragover', (e) => {
        if (!_draftActive || !_dragPayload) return;
        e.preventDefault();
        meldsArea.classList.add('is-drag-over');
      });
      meldsArea.addEventListener('dragleave', () => meldsArea.classList.remove('is-drag-over'));
      meldsArea.addEventListener('drop', (e) => {
        meldsArea.classList.remove('is-drag-over');
        if (!_draftActive || !_dragPayload) return;
        // 세트 카드에 직접 드롭된 경우는 카드 핸들러가 처리
        if (e.target && e.target.closest && e.target.closest('.tr-meld-group')) return;
        e.preventDefault();
        const ids = _resolveDraggedIds();
        _dragPayload = null;
        if (ids.length > 0) _createMeldFromTiles(ids);
      });
    }

    // PC 드래그앤드롭: 내 랙에 드롭 -> 이번 턴 낸 타일 회수
    const myRack = document.getElementById('tr-my-rack-card');
    if (myRack) {
      myRack.addEventListener('dragover', (e) => {
        if (!_draftActive || !_dragPayload || _dragPayload.source !== 'board') return;
        e.preventDefault();
        myRack.classList.add('is-drag-over');
      });
      myRack.addEventListener('dragleave', () => myRack.classList.remove('is-drag-over'));
      myRack.addEventListener('drop', (e) => {
        myRack.classList.remove('is-drag-over');
        if (!_draftActive || !_dragPayload || _dragPayload.source !== 'board') return;
        e.preventDefault();
        const ids = _resolveDraggedIds();
        _dragPayload = null;
        if (ids.length > 0) _returnSelectedToHand(ids);
      });
    }
  }

  function _resolveDraggedIds() {
    if (!_dragPayload) return [];
    if (_isTileSelected(_dragPayload.tileId)) {
      return _selected.map(s => s.tileId);
    }
    return [_dragPayload.tileId];
  }

  function _updateSortButtons() {
    const btnColor = document.getElementById('btn-tr-sort-color');
    const btnNum = document.getElementById('btn-tr-sort-num');
    if (btnColor) btnColor.classList.toggle('active', _sortMode === 'color');
    if (btnNum) btnNum.classList.toggle('active', _sortMode === 'num');
  }

  function _renderTileHtml(tid, opts = {}) {
    const m = _state.allTilesMap[tid];
    if (!m) return '';
    const isSel = !!opts.selected;
    const isFresh = !!opts.isFresh;
    const isFromMyHandThisTurn = !!opts.fromMyHandThisTurn;
    const colorCls = m.isJoker ? `is-joker-${m.variant || 'dark'}` : `is-${m.color}`;
    const draggableAttr = opts.draggable ? 'draggable="true"' : '';
    const selOrder = opts.selOrder || 0;

    return `
      <button type="button"
        class="tr-tile ${colorCls} ${opts.isRack ? 'is-rack' : 'is-board'} ${isSel ? 'is-selected' : ''} ${isFresh ? 'is-fresh-drop' : ''} ${isFromMyHandThisTurn ? 'is-my-draft' : ''}"
        data-tid="${_escapeHtml(tid)}"
        data-src="${opts.source || 'hand'}"
        ${opts.meldId ? `data-mid="${_escapeHtml(opts.meldId)}"` : ''}
        ${draggableAttr}
        ${opts.disabled ? 'disabled' : ''}>
        <span class="tr-tile-num">${m.isJoker ? '<i class="fa-solid fa-star"></i>' : m.num}</span>
        <span class="tr-tile-dot"></span>
        ${selOrder > 0 ? `<span class="tr-sel-badge">${selOrder}</span>` : ''}
      </button>
    `;
  }

  function _syncAndRender() {
    if (!_container) return;
    _ensureLocalDraft();
    _renderPlayersBar();
    _renderBoardAndRack();
    _updateTurnHud();

    if (_state.eventSeq > _playedEventSeq) {
      _playedEventSeq = _state.eventSeq;
    }

    if (_isHost && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({ type: 'tilerummy_sync', state: _state });
    }
  }

  function _renderPlayersBar() {
    const bar = document.getElementById('tr-players-bar');
    if (!bar) return;
    const curPlayer = _state.players[_state.currentTurnIdx];

    bar.innerHTML = _state.players.map(p => {
      const isTurn = _state.phase === 'playing' && curPlayer && String(curPlayer.id) === String(p.id);
      const isMe = String(p.id) === _myId;
      const isWin = _state.winnerId && String(_state.winnerId) === String(p.id);
      const tileCount = (isMe && _draftActive) ? _draftHand.length : p.tiles.length;
      const scoreInfo = _state.finalScores && _state.finalScores.find(r => String(r.id) === String(p.id));

      return `
        <div class="tr-player-chip ${isTurn ? 'is-turn' : ''} ${isMe ? 'is-me' : ''} ${p.eliminated ? 'is-out' : ''} ${isWin ? 'is-win' : ''}">
          <span class="tr-p-name">${_escapeHtml(p.name)}</span>
          <span class="tr-p-count"><i class="fa-solid fa-clone"></i> ${tileCount}</span>
          ${p.hasMelded
            ? '<span class="tr-p-tag is-registered">등록</span>'
            : '<span class="tr-p-tag">미등록</span>'}
          ${scoreInfo && _state.phase === 'gameover'
            ? `<span class="tr-p-score">${scoreInfo.isWinner ? '승리' : `${scoreInfo.score}점`}</span>`
            : ''}
        </div>
      `;
    }).join('');
  }

  function _renderBoardAndRack() {
    const curPlayer = _state.players[_state.currentTurnIdx];
    const isMyTurn = !_pendingActionLock && _state.phase === 'playing' && curPlayer && String(curPlayer.id) === _myId;
    const me = _getMyPlayer();
    const isNewEvent = _state.eventSeq > _playedEventSeq;
    const freshSet = new Set(isNewEvent ? (_state.lastPlayedTileIds || []) : []);

    const activeBoard = _draftActive ? _draftBoard : _state.board;
    const activeHand = _draftActive
      ? _draftHand
      : (me ? _sortTileIds(me.tiles, _sortMode, _state.allTilesMap) : []);

    // 1. 공용 테이블 세트 영역
    const meldsArea = document.getElementById('tr-melds-area');
    const tableHint = document.getElementById('tr-table-hint');
    if (meldsArea) {
      if (activeBoard.length === 0) {
        meldsArea.innerHTML = `
          <div class="tr-empty-table">
            <i class="fa-solid fa-layer-group"></i>
            <span>${isMyTurn ? '내 타일을 선택해 "+ 새 세트"를 누르거나 이곳으로 드래그하세요 (최초 30점 이상)' : '아직 테이블에 내려놓은 타일 세트가 없습니다.'}</span>
          </div>
        `;
      } else {
        meldsArea.innerHTML = activeBoard.map(meld => {
          const check = _validateMeld(meld.tiles, _state.allTilesMap);
          const lockedByFirstMeld = _draftActive && me && !me.hasMelded &&
            meld.tiles.some(tid => !_draftOrigHandSet.has(tid));
          const canDropSelection = isMyTurn && _selected.length > 0 && !lockedByFirstMeld;

          const tilesHtml = meld.tiles.map(tid => {
            const selIdx = _selected.findIndex(s => s.tileId === tid);
            const fromMyHand = _draftActive && _draftOrigHandSet.has(tid);
            return _renderTileHtml(tid, {
              source: 'board',
              meldId: meld.id,
              isRack: false,
              selected: selIdx >= 0,
              selOrder: selIdx >= 0 ? selIdx + 1 : 0,
              isFresh: freshSet.has(tid),
              fromMyHandThisTurn: fromMyHand,
              draggable: isMyTurn && !lockedByFirstMeld,
              disabled: !isMyTurn || lockedByFirstMeld
            });
          }).join('');

          return `
            <div class="tr-meld-group ${check.valid ? 'is-valid' : 'is-invalid'} ${canDropSelection ? 'is-accepting' : ''} ${lockedByFirstMeld ? 'is-locked' : ''}" data-mid="${_escapeHtml(meld.id)}">
              <div class="tr-meld-tiles">${tilesHtml}</div>
              ${canDropSelection ? `<button type="button" class="tr-meld-add-btn" data-mid="${_escapeHtml(meld.id)}" title="선택한 타일 합치기"><i class="fa-solid fa-plus"></i></button>` : ''}
              ${!check.valid ? '<span class="tr-meld-warn" title="3장 이상 유효한 그룹 또는 런이어야 합니다"><i class="fa-solid fa-exclamation"></i></span>' : ''}
            </div>
          `;
        }).join('');

        if (isMyTurn) {
          // 타일 클릭(선택) & 드래그 시작
          meldsArea.querySelectorAll('.tr-tile').forEach(btn => {
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              _toggleTileSelection('board', btn.dataset.tid, btn.dataset.mid);
            });
            btn.addEventListener('dragstart', (e) => {
              _dragPayload = { source: 'board', tileId: btn.dataset.tid, meldId: btn.dataset.mid };
              if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', btn.dataset.tid);
              }
            });
            btn.addEventListener('dragend', () => { _dragPayload = null; });
          });

          // + 합치기 버튼 클릭
          meldsArea.querySelectorAll('.tr-meld-add-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              const ids = _selected.map(s => s.tileId);
              if (ids.length > 0) _addTilesToMeld(btn.dataset.mid, ids);
            });
          });

          // 세트 배경 클릭(선택 타일 있을 때 합치기) & 드래그 드롭
          meldsArea.querySelectorAll('.tr-meld-group').forEach(grp => {
            const mid = grp.dataset.mid;
            grp.addEventListener('click', () => {
              if (_selected.length > 0 && !grp.classList.contains('is-locked')) {
                _addTilesToMeld(mid, _selected.map(s => s.tileId));
              }
            });
            grp.addEventListener('dragover', (e) => {
              if (!_dragPayload || grp.classList.contains('is-locked')) return;
              e.preventDefault();
              grp.classList.add('is-drag-over');
            });
            grp.addEventListener('dragleave', () => grp.classList.remove('is-drag-over'));
            grp.addEventListener('drop', (e) => {
              grp.classList.remove('is-drag-over');
              if (!_dragPayload || grp.classList.contains('is-locked')) return;
              e.preventDefault();
              e.stopPropagation();
              const ids = _resolveDraggedIds();
              const rect = grp.getBoundingClientRect ? grp.getBoundingClientRect() : null;
              const side = (rect && e.clientX < rect.left + rect.width * 0.35) ? 'left' : 'right';
              _dragPayload = null;
              if (ids.length > 0) _addTilesToMeld(mid, ids, side);
            });
          });
        }
      }
    }

    if (tableHint) {
      if (!isMyTurn) {
        tableHint.textContent = _state.phase === 'gameover' ? '게임이 종료되었습니다.' : '상대방 차례를 기다리는 중...';
      } else if (_selected.length > 0) {
        tableHint.textContent = `${_selected.length}장 선택됨 · "+ 새 세트" 또는 테이블 세트의 "+"를 누르세요`;
      } else if (me && !me.hasMelded) {
        tableHint.textContent = '내 타일로 합계 30점 이상 세트를 만들어 등록하세요';
      } else {
        tableHint.textContent = '타일을 탭하거나 드래그해 자유롭게 조합·분할하세요';
      }
    }

    // 2. 중앙 로그 & 액션 버튼 바
    const logBanner = document.getElementById('tr-log-banner');
    if (logBanner) {
      logBanner.textContent = _state.lastActionMsg || '';
    }
    _renderActionRow(isMyTurn, me);

    // 3. 내 타일 랙
    const myRow = document.getElementById('tr-my-tiles-row');
    const myCount = document.getElementById('tr-my-count');
    if (myCount) myCount.textContent = String(activeHand.length);
    if (myRow) {
      if (activeHand.length === 0) {
        myRow.innerHTML = `<div class="tr-rack-empty">🎉 모든 타일을 내려놓았습니다!</div>`;
      } else {
        myRow.innerHTML = activeHand.map(tid => {
          const selIdx = _selected.findIndex(s => s.tileId === tid);
          return _renderTileHtml(tid, {
            source: 'hand',
            isRack: true,
            selected: selIdx >= 0,
            selOrder: selIdx >= 0 ? selIdx + 1 : 0,
            draggable: isMyTurn,
            disabled: !isMyTurn
          });
        }).join('');

        if (isMyTurn) {
          myRow.querySelectorAll('.tr-tile').forEach(btn => {
            btn.addEventListener('click', () => {
              _toggleTileSelection('hand', btn.dataset.tid, null);
            });
            btn.addEventListener('dragstart', (e) => {
              _dragPayload = { source: 'hand', tileId: btn.dataset.tid, meldId: null };
              if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', btn.dataset.tid);
              }
            });
            btn.addEventListener('dragend', () => { _dragPayload = null; });
          });
        }
      }
    }

    _renderPlayersBar();
    _updateTurnHud();
  }

  function _renderActionRow(isMyTurn, me) {
    const row = document.getElementById('tr-action-row');
    if (!row) return;

    if (!isMyTurn) {
      if (_state.phase === 'gameover' && _state.finalScores) {
        row.innerHTML = _state.finalScores.map(r => `
          <span class="tr-final-pill ${r.isWinner ? 'is-win' : ''}">
            ${r.isWinner ? '🏆 ' : ''}${_escapeHtml(r.name)}: ${r.remainingCount}장 (${r.score}점)
          </span>
        `).join('');
      } else {
        row.innerHTML = '';
      }
      return;
    }

    const commitCheck = _validateTurnCommit(
      _draftOrigBoard,
      [..._draftOrigHandSet],
      _draftBoard,
      me ? me.hasMelded : false,
      _state.allTilesMap
    );

    const hasSel = _selected.length > 0;
    const canSplit = _selected.length === 1 && _selected[0].source === 'board' && me && me.hasMelded;
    const canReturn = _selected.some(s => s.source === 'board' && _draftOrigHandSet.has(s.tileId));
    const hasUndo = _draftHistory.length > 0;

    // 최초 등록 전 실시간 점수 표시 배지
    let meldScorePill = '';
    if (me && !me.hasMelded) {
      const pts = _calcDraftInitialPoints();
      const met = pts >= INITIAL_MELD_MIN_POINTS;
      meldScorePill = `<span class="tr-score-meter ${met ? 'is-ok' : ''}">등록 점수 ${pts} / ${INITIAL_MELD_MIN_POINTS}</span>`;
    }

    row.innerHTML = `
      ${meldScorePill}
      <button type="button" class="tr-act-btn is-new" id="btn-tr-new-meld" ${hasSel ? '' : 'disabled'}>
        <i class="fa-solid fa-plus"></i> 새 세트${hasSel ? ` (${_selected.length})` : ''}
      </button>
      ${canSplit ? `<button type="button" class="tr-act-btn is-util" id="btn-tr-split"><i class="fa-solid fa-scissors"></i> 분할</button>` : ''}
      ${canReturn ? `<button type="button" class="tr-act-btn is-util" id="btn-tr-return"><i class="fa-solid fa-arrow-down"></i> 회수</button>` : ''}
      <button type="button" class="tr-act-btn is-util" id="btn-tr-undo" ${hasUndo ? '' : 'disabled'} title="한 단계 되돌리기">
        <i class="fa-solid fa-rotate-left"></i> 취소
      </button>
      <button type="button" class="tr-act-btn is-util" id="btn-tr-reset" ${hasUndo ? '' : 'disabled'} title="이번 턴 원복">
        <i class="fa-solid fa-arrows-rotate"></i> 원복
      </button>
      <button type="button" class="tr-act-btn is-draw" id="btn-tr-draw-pass">
        <i class="fa-solid fa-hand-holding"></i> ${_state.deck.length > 0 ? '1장 뽑기' : '패스'}
      </button>
      <button type="button" class="tr-act-btn is-commit" id="btn-tr-commit" ${commitCheck.ok ? '' : 'disabled'} title="${_escapeHtml(commitCheck.reason || '턴 완료')}">
        <i class="fa-solid fa-check"></i> 턴 완료
      </button>
    `;

    const bind = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', fn);
    };

    bind('btn-tr-new-meld', () => {
      if (_selected.length > 0) _createMeldFromTiles(_selected.map(s => s.tileId));
    });
    bind('btn-tr-split', _splitSelectedMeld);
    bind('btn-tr-return', () => _returnSelectedToHand());
    bind('btn-tr-undo', _undoDraft);
    bind('btn-tr-reset', () => _resetDraftToBase(true));
    bind('btn-tr-draw-pass', () => {
      _resetDraftToBase(false);
      _dispatchAction({ action: 'draw_pass' });
    });
    bind('btn-tr-commit', () => {
      const recheck = _validateTurnCommit(
        _draftOrigBoard,
        [..._draftOrigHandSet],
        _draftBoard,
        me ? me.hasMelded : false,
        _state.allTilesMap
      );
      if (!recheck.ok) {
        _showInlineHint(recheck.reason);
        return;
      }
      _dispatchAction({ action: 'commit_turn', board: recheck.normalizedBoard });
    });
  }

  function _calcDraftInitialPoints() {
    let total = 0;
    for (const m of _draftBoard) {
      if (m.tiles.every(tid => _draftOrigHandSet.has(tid))) {
        const res = _validateMeld(m.tiles, _state.allTilesMap);
        if (res.valid) total += res.points;
      }
    }
    return total;
  }

  function _updateTurnHud() {
    const turnLabel = document.getElementById('tr-turn-label');
    const turnText = document.getElementById('tr-turn-text');
    const deckPill = document.getElementById('tr-deck-pill');
    const meldPill = document.getElementById('tr-meld-pill');

    const curPlayer = _state.players[_state.currentTurnIdx];
    const me = _getMyPlayer();
    const isMine = curPlayer && String(curPlayer.id) === _myId;

    if (deckPill) {
      deckPill.textContent = `남은 타일: ${_state.deck.length}장`;
    }
    if (meldPill && me) {
      meldPill.textContent = me.hasMelded ? '자유 재배열 가능' : '최초 30점 등록 전';
      meldPill.className = `game-hud-pill ${me.hasMelded ? 'is-accent' : 'is-neutral'}`;
    }

    if (!turnText) return;
    if (_state.phase === 'gameover') {
      if (turnLabel) turnLabel.className = 'turn-label';
      const w = _state.players.find(p => String(p.id) === String(_state.winnerId));
      turnText.textContent = w ? `${w.name} 님 승리` : '게임 종료';
      return;
    }

    if (!curPlayer) return;
    if (turnLabel) turnLabel.className = 'turn-label ' + (isMine ? 'my-turn' : 'opp-turn');
    turnText.textContent = isMine ? `내 턴 (${_turnTimeLeft}초)` : `${curPlayer.name} 님 (${_turnTimeLeft}초)`;
  }

  function _dispatchAction(payload) {
    if (_isHost) {
      _handleAction(payload, _myId);
    } else if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      _pendingActionLock = true;
      _renderActionRow(false, _getMyPlayer());
      P2P.send({
        type: 'tilerummy_action',
        playerId: _myId,
        payload
      });
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     7. P2P 메시지 & 스냅샷 & 중도 이탈 처리
     ═══════════════════════════════════════════════════════════════════ */
  function _onP2PMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;
    if (data.type === 'tilerummy_action') {
      if (_isHost && data.payload) {
        _handleAction(data.payload, data.playerId || senderId);
      }
    } else if (data.type === 'tilerummy_sync') {
      if (!_isHost && data.state) {
        _state = data.state;
        _pendingActionLock = false;
        _syncAndRender();
      }
    }
  }

  function sendSnapshotTo(targetPeerId) {
    if (!_isHost) return;
    if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({ type: 'tilerummy_sync', state: _state }, targetPeerId);
    }
  }

  function removePlayer(playerId) {
    if (_state.phase === 'gameover') return;
    const idx = _state.players.findIndex(p => String(p.id) === String(playerId));
    if (idx === -1) return;
    const leaver = _state.players[idx];
    leaver.eliminated = true;
    _state.lastActionMsg = `${leaver.name} 님이 퇴장했습니다.`;

    if (_isHost) {
      const alive = _state.players.filter(p => !p.eliminated);
      if (alive.length <= 1) {
        _finishGame(alive[0], 'opponent_left');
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
