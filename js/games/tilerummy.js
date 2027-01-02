/**
 * tilerummy.js - 가치아케이드 타일 러미 (Tile Rummy)
 * 2~4인 실시간 라이브 2D 그리드 테이블 + 자유 정렬 2열 타일 랙 + 꾹 누르기 묶음 드래그
 * - 4색(빨강/파랑/주황/검정) 1~13 각 2세트(104장) + 와일드(★) 2장 = 총 106장
 * - 최초 등록 30점 규칙, 등록 후 자유로운 테이블 분할·재배치·와일드 재활용 정통 룰
 * - 테이블 타일 잡기·이동·내려놓기 전 과정을 P2P로 모든 참가자에게 실시간 중계
 * - PC 마우스 & 모바일 터치 통합 포인터 드래그 + 320ms 꾹 누르기 연결 묶음 들기 + 원탭 호환
 */
const TileRummyGame = (() => {
  'use strict';

  const BOT_NICKNAMES = [
    '민준', '서연', '지훈', '하은', '도윤',
    '수빈', '현우', '예진', '주원', '유진'
  ];

  const COLORS = ['red', 'blue', 'amber', 'black'];
  const COLOR_ORDER = { red: 0, blue: 1, amber: 2, black: 3, joker: 4 };

  const GRID_ROWS = 9;
  const GRID_COLS = 20;
  const RACK_ROWS = 2;
  const MIN_RACK_COLS = 14;

  const INITIAL_HAND_SIZE = 14;
  const INITIAL_MELD_MIN_POINTS = 30;
  const TURN_SECONDS = 60;
  const LONG_PRESS_MS = 320;
  const DRAG_THRESHOLD_PX = 7;
  const TOUCH_DRAG_THRESHOLD_PX = 10;

  let _container = null;
  let _onResult = null;
  let _context = null;
  let _myId = 'host';
  let _isHost = false;

  let _state = {
    players: [],         // { id, name, isBot, avatarIcon, avatarColor, tiles: [tileId], hasMelded: false, eliminated: false }
    deck: [],            // 남은 타일 ID 배열
    tableGrid: {},       // "r,c" -> tileId (실시간 라이브 테이블)
    turnStartGrid: {},   // "r,c" -> tileId (이번 턴 시작 스냅샷 — 호스트 권위 검증/원복 기준)
    allTilesMap: {},     // tileId -> { id, color, num, isJoker, copy, variant? }
    currentTurnIdx: 0,
    phase: 'playing',    // 'playing' | 'gameover'
    winnerId: null,
    consecutivePasses: 0,
    lastPlayedTileIds: [],
    eventSeq: 0,
    lastEvent: null,     // { seq, type, actorId, count, winnerId }
    roundCount: 1,
    finalScores: null,
    turnTimerSeq: 0,
    turnRemainingSec: TURN_SECONDS
  };

  // 개인 2열 랙 자유 배치 상태 (턴이 바뀌어도 내가 정리한 위치 그대로 유지!)
  let _rackCols = MIN_RACK_COLS;
  let _rackGrid = {};          // "r,c" -> tileId (r: 0..1)
  let _rackSortMode = 'color'; // 'color'(123) | 'num'(777)

  // 현재 내 턴 드래프트 & 실행취소 스택
  let _turnStartHandSet = new Set();
  let _turnStartGridIds = new Set();
  let _draftBaseSeq = -1;
  let _undoStack = [];         // [{ tableGrid, rackGrid }]

  // 실시간 원격 플레이어 호버 미리보기 및 최근 이동 강조
  let _remoteHover = null;     // { actorId, tiles: [tileId], r, c }
  let _recentMovedIds = new Set();
  let _recentMovedTimer = null;
  let _lastHoverSendTs = 0;
  let _lastHoverKey = '';

  // 통합 포인터 드래그 + 320ms 꾹 누르기 묶음 들기 + 원탭 선택
  let _pointerState = null;
  let _dragGhostEl = null;
  let _tapSelected = null;     // { source: 'rack'|'table', tileIds: [id], originCells: [{r,c,id}] }

  const MIN_TABLE_ZOOM = 0.55;
  const DEFAULT_TABLE_ZOOM = 1.0;
  const MAX_TABLE_ZOOM = 2.2;
  const ZOOM_STEP = 0.2;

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
  let _lastHoverSoundTs = 0;
  let _turnChimeTimer = null;
  let _autoScrollRaf = null;
  let _resizeTimer = null;
  let _resizeObserver = null;
  let _lastMinRackCols = MIN_RACK_COLS;
  let _isDevMode = false;
  let _devRacksByPlayer = {};
  let _activeRackPlayerId = null;

  // 모바일 핀치 줌 & 빈 공간 드래그 이동 상태
  let _tableZoom = DEFAULT_TABLE_ZOOM;
  let _tablePointers = new Map();
  let _pinchSession = null;
  let _panSession = null;
  let _lastEmptyTapTs = 0;
  let _suppressTableEmptyClickUntil = 0;

  function _bumpTurnTimerFields(sec = TURN_SECONDS) {
    _state.turnTimerSeq = (_state.turnTimerSeq || 0) + 1;
    _state.turnRemainingSec = sec;
  }

  function _getMinRackCols() {
    const winW = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1200;
    if (winW <= 480) return 9;
    if (winW <= 640) return 11;
    return MIN_RACK_COLS;
  }

  function _toggleHostMobileLayoutClass() {
    // GachiStage(.is-gachi-stage)가 PC·모바일 레이아웃을 통합 관리
  }

  /* ═══════════════════════════════════════════════════════════════════
     1. 덱 생성 & 2D 그리드 / 정통 세트 검증 엔진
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

  function _cellKey(r, c) {
    return `${r},${c}`;
  }

  function _cloneGrid(grid) {
    const out = {};
    if (!grid) return out;
    Object.keys(grid).forEach(k => {
      if (grid[k]) out[k] = grid[k];
    });
    return out;
  }

  function _getGridTileIds(grid) {
    const ids = [];
    if (!grid) return ids;
    Object.keys(grid).forEach(k => {
      if (grid[k]) ids.push(grid[k]);
    });
    return ids;
  }

  /**
   * 2D 그리드에서 가로로 연속된 모든 세트(Segment) 추출
   */
  function _extractMeldsFromGrid(grid, rows = GRID_ROWS, cols = GRID_COLS) {
    const melds = [];
    if (!grid) return melds;
    for (let r = 0; r < rows; r++) {
      let c = 0;
      while (c < cols) {
        const tid = grid[_cellKey(r, c)];
        if (!tid) {
          c++;
          continue;
        }
        const startCol = c;
        const cells = [];
        const tiles = [];
        while (c < cols && grid[_cellKey(r, c)]) {
          const id = grid[_cellKey(r, c)];
          cells.push({ r, c, id });
          tiles.push(id);
          c++;
        }
        melds.push({
          id: `r${r}_c${startCol}`,
          row: r,
          startCol,
          cells,
          tiles
        });
      }
    }
    return melds;
  }

  /**
   * 특정 좌표 (r, c)부터 오른쪽으로 붙어 있는 연결 묶음 추출
   * - fromHereOnly=true(꾹 누르기/재탭): 선택한 타일부터 그 오른쪽 끝까지만 분리해 들기
   */
  function _getConnectedSegment(grid, r, c, maxCols, lockedSet = null, fromHereOnly = true) {
    const centerId = grid[_cellKey(r, c)];
    if (!centerId) return null;
    if (lockedSet && lockedSet.has(centerId)) return null;

    let left = c;
    if (!fromHereOnly) {
      while (left > 0) {
        const prev = grid[_cellKey(r, left - 1)];
        if (!prev || (lockedSet && lockedSet.has(prev))) break;
        left--;
      }
    }
    let right = c;
    while (right < maxCols - 1) {
      const next = grid[_cellKey(r, right + 1)];
      if (!next || (lockedSet && lockedSet.has(next))) break;
      right++;
    }

    const cells = [];
    const tileIds = [];
    for (let col = left; col <= right; col++) {
      const id = grid[_cellKey(r, col)];
      cells.push({ r, c: col, id });
      tileIds.push(id);
    }
    return { row: r, startCol: left, cells, tileIds };
  }

  /**
   * 테이블 세트 중간에서 타일을 뺐을 때 남은 조각들이 유효한 세트를 이루면 빈칸을 자동으로 닫아 합침
   */
  function _autoCollapseTableGapAfterRemoval(gridBefore, gridAfter, removedCells) {
    if (!removedCells || removedCells.length === 0) return false;
    const row = removedCells[0].r;
    if (!removedCells.every(cell => cell.r === row)) return false;

    const minC = Math.min(...removedCells.map(cell => cell.c));
    const maxC = Math.max(...removedCells.map(cell => cell.c));

    // 제거 전 같은 행의 원래 연속 구간 [segLeft .. segRight] 확인
    let segLeft = minC;
    while (segLeft > 0 && gridBefore[_cellKey(row, segLeft - 1)]) segLeft--;
    let segRight = maxC;
    while (segRight < GRID_COLS - 1 && gridBefore[_cellKey(row, segRight + 1)]) segRight++;

    // 제거 후 남은 타일 수집 & 중간 빈칸(갭) 존재 여부 검사
    const remainingIds = [];
    let firstCol = -1;
    let lastCol = -1;
    for (let c = segLeft; c <= segRight; c++) {
      const tid = gridAfter[_cellKey(row, c)];
      if (tid) {
        remainingIds.push(tid);
        if (firstCol === -1) firstCol = c;
        lastCol = c;
      }
    }

    // 3장 미만이면 유효한 세트가 될 수 없고, 이미 빈칸 없이 붙어 있으면 합칠 필요 없음
    if (remainingIds.length < 3 || firstCol === -1) return false;
    const isAlreadyContiguous = (lastCol - firstCol + 1 === remainingIds.length);
    if (isAlreadyContiguous) return false;

    const check = _validateMeld(remainingIds, _state.allTilesMap, true);
    if (!check.valid) return false;

    // 유효한 나머지 세트 -> 왼쪽 기준점(firstCol)부터 빈칸 없이 하나로 합침
    for (let c = segLeft; c <= segRight; c++) {
      delete gridAfter[_cellKey(row, c)];
    }
    remainingIds.forEach((tid, idx) => {
      gridAfter[_cellKey(row, firstCol + idx)] = tid;
    });
    return true;
  }

  /**
   * 그룹 검증 (같은 숫자, 서로 다른 색, 3~4장)
   */
  function _checkGroup(tileIds, map) {
    if (!tileIds || tileIds.length < 3 || tileIds.length > 4) return null;
    const metas = tileIds.map(id => map[id]).filter(Boolean);
    if (metas.length !== tileIds.length) return null;

    const normals = metas.filter(m => !m.isJoker);
    if (normals.length === 0) return null;

    const targetNum = normals[0].num;
    const seenColors = new Set();
    for (const m of normals) {
      if (m.num !== targetNum) return null;
      if (seenColors.has(m.color)) return null;
      seenColors.add(m.color);
    }

    const ordered = [...tileIds].sort((a, b) =>
      (COLOR_ORDER[map[a].color] ?? 9) - (COLOR_ORDER[map[b].color] ?? 9)
    );
    return { valid: true, type: 'group', points: targetNum * tileIds.length, orderedTiles: ordered, num: targetNum };
  }

  /**
   * 런 엄격 좌→우 순서 검증 (같은 색, 연속 오름차순 1~13, 13→1 순환 불가)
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

    const len = metas.length;
    const points = (len * (2 * base + len - 1)) / 2;
    return { valid: true, type: 'run', color, startNum: base, endNum: base + len - 1, points, orderedTiles: [...tileIds] };
  }

  /**
   * 런 유연 정렬 검증 (봇 조합 탐색 및 랙 자동 정렬용)
   */
  function _checkRunFlexible(tileIds, map) {
    if (!tileIds || tileIds.length < 3 || tileIds.length > 13) return null;
    const strict = _checkRunStrictOrder(tileIds, map);
    if (strict) return strict;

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
      if (normals[i].num === normals[i - 1].num) return null;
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

  function _validateMeld(tileIds, map, strictRun = true) {
    const groupRes = _checkGroup(tileIds, map);
    if (groupRes) return groupRes;
    const runRes = strictRun ? _checkRunStrictOrder(tileIds, map) : _checkRunFlexible(tileIds, map);
    if (runRes) return runRes;
    return { valid: false, type: null, points: 0, orderedTiles: [...(tileIds || [])] };
  }

  /**
   * 2D 그리드 기반 턴 확정 전체 정통 규칙 검증 (호스트 권위 검증)
   */
  function _validateTurnCommit(turnStartGrid, origHand, nextGrid, hasMelded, map) {
    const startIds = new Set(_getGridTileIds(turnStartGrid));
    const handSet = new Set(origHand || []);

    const nextIds = new Set();
    const cleanGrid = {};
    for (const key of Object.keys(nextGrid || {})) {
      const tid = nextGrid[key];
      if (!tid) continue;
      const parts = key.split(',');
      const r = Number(parts[0]);
      const c = Number(parts[1]);
      if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || r >= GRID_ROWS || c < 0 || c >= GRID_COLS) {
        return { ok: false, reason: '유효하지 않은 테이블 좌표입니다.' };
      }
      if (!map[tid]) return { ok: false, reason: '알 수 없는 타일이 포함되어 있습니다.' };
      if (nextIds.has(tid)) return { ok: false, reason: '중복된 타일이 있습니다.' };
      if (!startIds.has(tid) && !handSet.has(tid)) return { ok: false, reason: '보유하지 않은 타일입니다.' };
      nextIds.add(tid);
      cleanGrid[_cellKey(r, c)] = tid;
    }

    // 1. 기존 테이블 타일이 모두 테이블에 남아 있어야 함
    for (const tid of startIds) {
      if (!nextIds.has(tid)) {
        return { ok: false, reason: '기존 테이블 타일을 랙으로 가져갈 수 없습니다.' };
      }
    }

    // 2. 내 손패에서 최소 1장 이상 내려놓아야 함
    const playedIds = [];
    for (const tid of nextIds) {
      if (handSet.has(tid)) playedIds.push(tid);
    }
    if (playedIds.length === 0) {
      return { ok: false, reason: '타일을 1장 이상 내려놓아야 합니다.' };
    }

    // 3. 테이블 위 모든 가로 연속 세트가 유효해야 함
    const melds = _extractMeldsFromGrid(cleanGrid);
    const invalidMeldIds = [];
    let pureNewPoints = 0;

    for (const m of melds) {
      const res = _validateMeld(m.tiles, map, true);
      if (!res.valid) {
        invalidMeldIds.push(m.id);
      }
      m._res = res;
    }
    if (invalidMeldIds.length > 0) {
      return { ok: false, reason: '규칙에 맞지 않는 타일 묶음이 있습니다.', invalidMeldIds };
    }

    // 4. 최초 등록(30점 규칙) 검증
    if (!hasMelded) {
      const origMeldsSig = _extractMeldsFromGrid(turnStartGrid)
        .map(m => m.tiles.join(','))
        .sort();
      const untouchedSig = [];

      for (const m of melds) {
        const hasHand = m.tiles.some(tid => handSet.has(tid));
        const hasStart = m.tiles.some(tid => startIds.has(tid));
        if (hasHand && hasStart) {
          return { ok: false, reason: '최초 30점 등록 전에는 기존 세트에 붙일 수 없습니다.' };
        }
        if (hasStart) {
          untouchedSig.push(m.tiles.join(','));
        } else {
          pureNewPoints += m._res.points;
        }
      }

      untouchedSig.sort();
      if (untouchedSig.length !== origMeldsSig.length ||
          untouchedSig.some((sig, i) => sig !== origMeldsSig[i])) {
        return { ok: false, reason: '최초 등록 전에는 기존 테이블 세트를 변경할 수 없습니다.' };
      }

      if (pureNewPoints < INITIAL_MELD_MIN_POINTS) {
        return {
          ok: false,
          reason: `최초 등록은 ${INITIAL_MELD_MIN_POINTS}점 이상이어야 합니다. (현재 ${pureNewPoints}점)`,
          initialMeldPoints: pureNewPoints
        };
      }
    }

    const playedSet = new Set(playedIds);
    const nextHand = (origHand || []).filter(tid => !playedSet.has(tid));

    return {
      ok: true,
      reason: '',
      initialMeldPoints: pureNewPoints,
      playedIds,
      cleanGrid,
      nextHand
    };
  }

  function _calcHandPenaltyPoints(tileIds, map) {
    return (tileIds || []).reduce((sum, id) => {
      const m = map[id];
      return m ? sum + (m.isJoker ? 30 : m.num) : sum;
    }, 0);
  }

  /**
   * 이미 테이블에 완성된 카드덱 옆/위에 다른 완성된 카드덱을 놓으려 할 때
   * 두 덱이 합쳐지지 않도록 최소 1칸의 빈 여백을 두고 자동 배치한다.
   */
  function _placeCompleteDeckOnRow(rowArr, maxCols, startC, tileIds, lockedSet, map) {
    const L = tileIds.length;
    if (L === 0 || L > maxCols || !map) return undefined;

    const segs = [];
    let c = 0;
    while (c < maxCols) {
      if (!rowArr[c]) {
        c++;
        continue;
      }
      const sStart = c;
      const tiles = [];
      while (c < maxCols && rowArr[c]) {
        tiles.push(rowArr[c]);
        c++;
      }
      const sEnd = c - 1;
      const isComplete = tiles.length >= 3 && _validateMeld(tiles, map, true).valid;
      const isLocked = lockedSet ? tiles.some(tid => lockedSet.has(tid)) : false;
      segs.push({ startC: sStart, endC: sEnd, tiles, isComplete, isLocked });
    }

    if (!segs.some(s => s.isComplete)) return undefined;

    const canPlaceCleanWithoutMoving = (candC) => {
      if (candC < 0 || candC + L > maxCols) return false;
      for (let i = 0; i < L; i++) {
        if (rowArr[candC + i]) return false;
      }
      const leftSeg = candC > 0 ? segs.find(s => s.endC === candC - 1) : null;
      const rightSeg = (candC + L < maxCols) ? segs.find(s => s.startC === candC + L) : null;
      if (leftSeg && (leftSeg.isComplete || (lockedSet && lockedSet.size > 0 && leftSeg.isLocked))) return false;
      if (rightSeg && (rightSeg.isComplete || (lockedSet && lockedSet.size > 0 && rightSeg.isLocked))) return false;
      return true;
    };

    if (canPlaceCleanWithoutMoving(startC)) {
      const arr = [...rowArr];
      for (let i = 0; i < L; i++) arr[startC + i] = tileIds[i];
      return { arr, startC };
    }

    for (const d of [1, -1]) {
      const candC = startC + d;
      if (canPlaceCleanWithoutMoving(candC)) {
        const arr = [...rowArr];
        for (let i = 0; i < L; i++) arr[candC + i] = tileIds[i];
        return { arr, startC: candC };
      }
    }

    const lockedSegs = segs.filter(s => s.isLocked);
    const unlockedSegs = segs.filter(s => !s.isLocked);

    const overlapsLockedWithGap = (s, e) => {
      for (const ls of lockedSegs) {
        if (!(e < ls.startC - 1 || s > ls.endC + 1)) return ls;
      }
      return null;
    };

    const fitsUnlocked = (candC, leftSegs, rightSegs) => {
      if (candC < 0 || candC + L > maxCols) return null;
      if (overlapsLockedWithGap(candC, candC + L - 1)) return null;

      const placements = [];
      let totalCost = Math.abs(candC - startC) * 2;

      let cursorRight = candC - 2;
      for (let i = leftSegs.length - 1; i >= 0; i--) {
        const s = leftSegs[i];
        const w = s.tiles.length;
        let pos = Math.min(s.startC, cursorRight - w + 1);
        while (pos >= 0) {
          const hit = overlapsLockedWithGap(pos, pos + w - 1);
          if (!hit) break;
          pos = Math.min(cursorRight - w + 1, hit.startC - 1 - w);
        }
        if (pos < 0) return null;
        placements.push({ startC: pos, tiles: s.tiles });
        totalCost += Math.abs(pos - s.startC);
        cursorRight = pos - 2;
      }

      let cursorLeft = candC + L + 1;
      for (let i = 0; i < rightSegs.length; i++) {
        const s = rightSegs[i];
        const w = s.tiles.length;
        let pos = Math.max(s.startC, cursorLeft);
        while (pos + w <= maxCols) {
          const hit = overlapsLockedWithGap(pos, pos + w - 1);
          if (!hit) break;
          pos = Math.max(cursorLeft, hit.endC + 2);
        }
        if (pos + w > maxCols) return null;
        placements.push({ startC: pos, tiles: s.tiles });
        totalCost += Math.abs(pos - s.startC);
        cursorLeft = pos + w + 1;
      }

      return { candC, placements, totalCost };
    };

    let best = null;
    for (let dist = 0; dist <= maxCols; dist++) {
      const cands = dist === 0 ? [startC] : [startC + dist, startC - dist];
      for (const candC of cands) {
        if (candC < 0 || candC + L > maxCols) continue;
        for (let splitIdx = 0; splitIdx <= unlockedSegs.length; splitIdx++) {
          const res = fitsUnlocked(
            candC,
            unlockedSegs.slice(0, splitIdx),
            unlockedSegs.slice(splitIdx)
          );
          if (res && (!best || res.totalCost < best.totalCost)) {
            best = res;
          }
        }
      }
      if (best && best.totalCost <= dist * 2) break;
    }

    if (!best) return null;

    const arr = new Array(maxCols).fill(null);
    for (const ls of lockedSegs) {
      for (let i = 0; i < ls.tiles.length; i++) {
        arr[ls.startC + i] = ls.tiles[i];
      }
    }
    for (const p of best.placements) {
      for (let i = 0; i < p.tiles.length; i++) {
        arr[p.startC + i] = p.tiles[i];
      }
    }
    for (let i = 0; i < L; i++) {
      arr[best.candC + i] = tileIds[i];
    }
    return { arr, startC: best.candC };
  }

  /**
   * 2D 그리드의 지정 좌표에 타일 블록 배치 (필요 시 같은 행 인접 타일을 좌/우로 부드럽게 밀어 삽입)
   */
  function _placeBlockOnGrid(grid, maxRows, maxCols, targetR, targetC, tileIds, lockedSet = null, allowSwapSingle = false, origSingleCell = null, tileMapForCompleteSep = null) {
    const L = tileIds.length;
    if (L === 0 || targetR < 0 || targetR >= maxRows || L > maxCols) return null;

    const startC = Math.max(0, Math.min(maxCols - L, targetC));
    const next = _cloneGrid(grid);

    // 완성된 카드덱(3장 이상 유효) 배치 시 기존 완성된 덱 옆에 1칸 띄워 합쳐지지 않게 배치
    if (tileMapForCompleteSep && L >= 3 && _validateMeld(tileIds, tileMapForCompleteSep, true).valid) {
      const rowArrSep = [];
      for (let c = 0; c < maxCols; c++) {
        rowArrSep.push(next[_cellKey(targetR, c)] || null);
      }
      const sepRes = _placeCompleteDeckOnRow(rowArrSep, maxCols, startC, tileIds, lockedSet, tileMapForCompleteSep);
      if (sepRes === null) return null;
      if (sepRes && sepRes.arr) {
        for (let c = 0; c < maxCols; c++) {
          if (sepRes.arr[c]) next[_cellKey(targetR, c)] = sepRes.arr[c];
          else delete next[_cellKey(targetR, c)];
        }
        return { grid: next, startC: sepRes.startC };
      }
    }

    // 최초 등록 전에는 잠긴(기존 테이블) 타일 바로 옆에 붙이는 것도 차단
    if (lockedSet && lockedSet.size > 0) {
      const leftNeighbor = startC > 0 ? next[_cellKey(targetR, startC - 1)] : null;
      const rightNeighbor = (startC + L < maxCols) ? next[_cellKey(targetR, startC + L)] : null;
      if ((leftNeighbor && lockedSet.has(leftNeighbor)) || (rightNeighbor && lockedSet.has(rightNeighbor))) {
        return null;
      }
    }

    // 1. 목표 칸이 모두 비어 있으면 즉시 배치
    let allEmpty = true;
    for (let i = 0; i < L; i++) {
      if (next[_cellKey(targetR, startC + i)]) {
        allEmpty = false;
        break;
      }
    }
    const nudgeOutward = (rowNow, edgeC, step) => {
      let emptyC = edgeC;
      while (emptyC >= 0 && emptyC < maxCols && rowNow[emptyC]) {
        if (lockedSet && lockedSet.has(rowNow[emptyC])) return false;
        emptyC += step;
      }
      if (emptyC < 0 || emptyC >= maxCols) return false;
      for (let c = emptyC; c !== edgeC; c -= step) {
        rowNow[c] = rowNow[c - step];
      }
      rowNow[edgeC] = null;
      return true;
    };

    if (allEmpty) {
      for (let i = 0; i < L; i++) {
        next[_cellKey(targetR, startC + i)] = tileIds[i];
      }
      // 빈 틈(1칸)을 메워 좌/우 완성된 카드덱 두 개가 합쳐지려 할 때 한쪽 덱을 1칸 띄워 분리
      if (tileMapForCompleteSep && startC > 0 && startC + L < maxCols) {
        const rowNow = [];
        for (let c = 0; c < maxCols; c++) rowNow.push(next[_cellKey(targetR, c)] || null);
        if (rowNow[startC - 1] && rowNow[startC + L]) {
          const leftTiles = [];
          for (let c = startC - 1; c >= 0 && rowNow[c]; c--) leftTiles.unshift(rowNow[c]);
          const rightTiles = [];
          for (let c = startC + L; c < maxCols && rowNow[c]; c++) rightTiles.push(rowNow[c]);
          const leftComp = leftTiles.length >= 3 && _validateMeld(leftTiles, tileMapForCompleteSep, true).valid;
          const rightComp = rightTiles.length >= 3 && _validateMeld(rightTiles, tileMapForCompleteSep, true).valid;
          if ((leftComp || rightComp) && !_validateMeld([...leftTiles, ...tileIds, ...rightTiles], tileMapForCompleteSep, true).valid) {
            const attachLeft = _validateMeld([...leftTiles, ...tileIds], tileMapForCompleteSep, true).valid;
            const attachRight = _validateMeld([...tileIds, ...rightTiles], tileMapForCompleteSep, true).valid;
            let shifted = false;
            if (attachLeft && !attachRight) shifted = nudgeOutward(rowNow, startC + L, 1);
            else if (attachRight && !attachLeft) shifted = nudgeOutward(rowNow, startC - 1, -1);
            if (shifted) {
              for (let c = 0; c < maxCols; c++) {
                if (rowNow[c]) next[_cellKey(targetR, c)] = rowNow[c];
                else delete next[_cellKey(targetR, c)];
              }
            }
          }
        }
      }
      return { grid: next, startC };
    }

    // 2. 랙에서 1장 이동 시 점유된 칸에 놓으면 깔끔하게 자리 맞교환(Swap)
    if (allowSwapSingle && L === 1 && origSingleCell) {
      const occupant = next[_cellKey(targetR, startC)];
      if (occupant && (!lockedSet || !lockedSet.has(occupant))) {
        next[_cellKey(targetR, startC)] = tileIds[0];
        next[_cellKey(origSingleCell.r, origSingleCell.c)] = occupant;
        return { grid: next, startC };
      }
    }

    // 3. 같은 행에서 점유된 타일들을 오른쪽(또는 왼쪽)으로 부드럽게 밀어 공간 확보
    const rowArr = [];
    for (let c = 0; c < maxCols; c++) {
      rowArr.push(next[_cellKey(targetR, c)] || null);
    }

    // 오른쪽으로 밀기 시도
    const tryShiftRight = () => {
      const arr = [...rowArr];
      // startC 이후 연속적으로 비어있지 않은 블록을 필요한 만큼 우측 이동
      const moving = [];
      let scan = startC;
      while (scan < maxCols) {
        if (arr[scan]) {
          if (lockedSet && lockedSet.has(arr[scan])) return null;
          moving.push(arr[scan]);
          arr[scan] = null;
        }
        // startC + L 이후에 moving을 전부 넣을 수 있는 연속 공간 확인
        const neededEnd = startC + L + moving.length;
        if (neededEnd > maxCols) return null;
        if (scan + 1 >= neededEnd) break;
        scan++;
      }
      // moving을 startC + L부터 배치
      for (let i = 0; i < moving.length; i++) {
        if (arr[startC + L + i]) return null;
        arr[startC + L + i] = moving[i];
      }
      for (let i = 0; i < L; i++) {
        arr[startC + i] = tileIds[i];
      }
      // 잠긴 타일과 인접 확인
      if (lockedSet && lockedSet.size > 0) {
        if (startC > 0 && arr[startC - 1] && lockedSet.has(arr[startC - 1])) return null;
        if (startC + L < maxCols && arr[startC + L] && lockedSet.has(arr[startC + L])) return null;
      }
      return arr;
    };

    // 왼쪽으로 밀기 시도
    const tryShiftLeft = () => {
      const arr = [...rowArr];
      const endC = startC + L - 1;
      const moving = [];
      let scan = endC;
      while (scan >= 0) {
        if (arr[scan]) {
          if (lockedSet && lockedSet.has(arr[scan])) return null;
          moving.unshift(arr[scan]);
          arr[scan] = null;
        }
        const neededStart = startC - moving.length;
        if (neededStart < 0) return null;
        if (scan - 1 < neededStart) break;
        scan--;
      }
      for (let i = 0; i < moving.length; i++) {
        if (arr[startC - moving.length + i]) return null;
        arr[startC - moving.length + i] = moving[i];
      }
      for (let i = 0; i < L; i++) {
        arr[startC + i] = tileIds[i];
      }
      if (lockedSet && lockedSet.size > 0) {
        if (startC > 0 && arr[startC - 1] && lockedSet.has(arr[startC - 1])) return null;
        if (startC + L < maxCols && arr[startC + L] && lockedSet.has(arr[startC + L])) return null;
      }
      return arr;
    };

    const shifted = tryShiftRight() || tryShiftLeft();
    if (!shifted) return null;

    for (let c = 0; c < maxCols; c++) {
      if (shifted[c]) next[_cellKey(targetR, c)] = shifted[c];
      else delete next[_cellKey(targetR, c)];
    }
    return { grid: next, startC };
  }

  /**
   * 여러 세트를 2D 테이블 그리드에 1칸 간격으로 깔끔하게 자동 배치 (봇용)
   */
  function _layoutMeldsOnGrid(meldTileArrays) {
    const grid = {};
    let r = 0;
    let c = 0;

    for (const tiles of meldTileArrays) {
      if (!tiles || tiles.length === 0) continue;
      if (c > 0 && c + tiles.length > GRID_COLS) {
        r++;
        c = 0;
      }
      if (r >= GRID_ROWS) {
        // 공간이 빽빽할 경우 남은 빈 행 슬롯 탐색
        let placed = false;
        for (let rr = 0; rr < GRID_ROWS && !placed; rr++) {
          for (let cc = 0; cc <= GRID_COLS - tiles.length; cc++) {
            const res = _placeBlockOnGrid(grid, GRID_ROWS, GRID_COLS, rr, cc, tiles);
            if (res) {
              Object.keys(grid).forEach(k => delete grid[k]);
              Object.assign(grid, res.grid);
              placed = true;
              break;
            }
          }
        }
        continue;
      }
      for (let i = 0; i < tiles.length; i++) {
        grid[_cellKey(r, c + i)] = tiles[i];
      }
      c += tiles.length + 1; // 세트 간 1칸 공백 유지
    }
    return grid;
  }

  /**
   * 기존 테이블 그리드를 최대한 보존하면서 새 세트를 빈 공간에 추가 (봇용)
   */
  function _appendMeldToGrid(grid, tiles) {
    const L = tiles.length;
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c <= GRID_COLS - L; c++) {
        let ok = true;
        // 좌우 1칸 여백까지 비어 있어야 기존 세트와 엉키지 않음
        if (c > 0 && grid[_cellKey(r, c - 1)]) ok = false;
        if (ok && c + L < GRID_COLS && grid[_cellKey(r, c + L)]) ok = false;
        for (let i = 0; i < L && ok; i++) {
          if (grid[_cellKey(r, c + i)]) ok = false;
        }
        if (ok) {
          const next = _cloneGrid(grid);
          for (let i = 0; i < L; i++) next[_cellKey(r, c + i)] = tiles[i];
          return next;
        }
      }
    }
    // 빈 여백이 없으면 전체 깔끔하게 재배치
    const all = _extractMeldsFromGrid(grid).map(m => m.tiles);
    all.push(tiles);
    return _layoutMeldsOnGrid(all);
  }

  /* ═══════════════════════════════════════════════════════════════════
     2. 개인 2열 타일 랙 배치 & 123 / 777 자동 정렬
     ═══════════════════════════════════════════════════════════════════ */
  function _syncRackWithHand(handIds, forceSort = false) {
    const handSet = new Set(handIds || []);
    const minCols = _getMinRackCols();
    _lastMinRackCols = minCols;
    const neededCols = Math.max(minCols, Math.ceil((handIds.length + 4) / RACK_ROWS));
    _rackCols = neededCols;

    if (forceSort || Object.keys(_rackGrid).length === 0) {
      _arrangeRackSorted(handIds, _rackSortMode);
      return;
    }

    // 기존 사용자가 정리해 둔 위치 유지: 사라진 타일만 제거, 새로 들어온 타일은 빈 칸에 삽입
    const kept = new Set();
    const cleaned = {};
    Object.keys(_rackGrid).forEach(k => {
      const tid = _rackGrid[k];
      if (handSet.has(tid) && !kept.has(tid)) {
        const parts = k.split(',');
        const r = Number(parts[0]);
        const c = Number(parts[1]);
        if (r >= 0 && r < RACK_ROWS && c >= 0 && c < _rackCols) {
          cleaned[k] = tid;
          kept.add(tid);
        }
      }
    });

    const missing = (handIds || []).filter(tid => !kept.has(tid));
    for (const tid of missing) {
      let placed = false;
      for (let r = 0; r < RACK_ROWS && !placed; r++) {
        for (let c = 0; c < _rackCols && !placed; c++) {
          const k = _cellKey(r, c);
          if (!cleaned[k]) {
            cleaned[k] = tid;
            placed = true;
          }
        }
      }
    }
    _rackGrid = cleaned;
  }

  function _arrangeRackSorted(tileIds, mode) {
    const map = _state.allTilesMap;
    const compareTiles = (a, b) => {
      const ma = map[a];
      const mb = map[b];
      if (!ma || !mb) return 0;
      if (ma.isJoker !== mb.isJoker) return ma.isJoker ? 1 : -1;
      if (mode === 'num') {
        if (ma.num !== mb.num) return ma.num - mb.num;
        if (ma.color !== mb.color) return COLOR_ORDER[ma.color] - COLOR_ORDER[mb.color];
        return ma.copy - mb.copy;
      }
      if (ma.color !== mb.color) return COLOR_ORDER[ma.color] - COLOR_ORDER[mb.color];
      if (ma.num !== mb.num) return ma.num - mb.num;
      return ma.copy - mb.copy;
    };

    const normals = (tileIds || []).filter(id => map[id] && !map[id].isJoker).sort(compareTiles);
    const jokers = (tileIds || []).filter(id => map[id] && map[id].isJoker);

    // 1. 3장 이상 바로 낼 수 있는 유효 세트만 별도 묶음으로 추출, 나머지는 빈칸 없이 일괄 부착
    const playableGroups = [];
    const remainder = [];

    if (mode === 'num') {
      // 777 모드: 숫자별 서로 다른 색 3~4장 그룹 추출
      const byNum = {};
      for (let n = 1; n <= 13; n++) byNum[n] = [];
      normals.forEach(id => byNum[map[id].num].push(id));

      for (let n = 1; n <= 13; n++) {
        let pool = byNum[n];
        while (pool.length >= 3) {
          const picked = [];
          const usedColors = new Set();
          const left = [];
          pool.forEach(id => {
            const c = map[id].color;
            if (!usedColors.has(c) && picked.length < 4) {
              usedColors.add(c);
              picked.push(id);
            } else {
              left.push(id);
            }
          });
          if (picked.length >= 3) {
            picked.sort(compareTiles);
            playableGroups.push(picked);
            pool = left;
          } else {
            break;
          }
        }
        pool.forEach(id => remainder.push(id));
      }
    } else {
      // 123 모드: 색상별 3장 이상 연속 런 추출
      const byColor = {};
      COLORS.forEach(c => { byColor[c] = []; });
      normals.forEach(id => {
        if (byColor[map[id].color]) byColor[map[id].color].push(id);
      });

      COLORS.forEach(c => {
        let pool = byColor[c];
        while (pool.length >= 3) {
          // 각 숫자 1개씩만 사용해 가장 긴 연속 런 찾기
          const byN = {};
          pool.forEach(id => {
            const num = map[id].num;
            if (!byN[num]) byN[num] = [];
            byN[num].push(id);
          });

          let bestRun = [];
          let curNums = [];
          for (let n = 1; n <= 13; n++) {
            if (byN[n] && byN[n].length > 0) {
              curNums.push(n);
            } else {
              if (curNums.length >= 3 && curNums.length > bestRun.length) bestRun = [...curNums];
              curNums = [];
            }
          }
          if (curNums.length >= 3 && curNums.length > bestRun.length) bestRun = [...curNums];

          if (bestRun.length < 3) break;

          const pickedIds = [];
          const takenSet = new Set();
          bestRun.forEach(n => {
            const tid = byN[n][0];
            pickedIds.push(tid);
            takenSet.add(tid);
          });
          playableGroups.push(pickedIds);
          pool = pool.filter(id => !takenSet.has(id));
        }
        pool.forEach(id => remainder.push(id));
      });
    }

    remainder.sort(compareTiles);
    jokers.forEach(id => remainder.push(id));

    // 2. 2열 랙 배치: 3장 이상 세트는 1칸 여백으로 띄우고, 나머지는 빈칸 없이 다 붙여 배치
    const totalTiles = (tileIds || []).length;
    const minCols = _getMinRackCols();
    _lastMinRackCols = minCols;
    const gapCount = playableGroups.length > 0 ? (remainder.length > 0 ? playableGroups.length : playableGroups.length - 1) : 0;
    _rackCols = Math.max(minCols, Math.ceil((totalTiles + gapCount + 2) / RACK_ROWS));

    const nextGrid = {};
    let r = 0;
    let c = 0;

    playableGroups.forEach((grp, idx) => {
      if (c > 0 && c + grp.length > _rackCols) {
        if (r < RACK_ROWS - 1) {
          r++;
          c = 0;
        } else {
          _rackCols = Math.max(_rackCols, c + grp.length + (remainder.length > 0 ? 1 : 0));
        }
      }
      grp.forEach(tid => {
        if (c >= _rackCols) _rackCols = c + 1;
        nextGrid[_cellKey(r, c)] = tid;
        c++;
      });
      // 다음 낼 수 있는 세트 또는 나머지 묶음 전 1칸만 띄움
      const hasMoreAfter = (idx < playableGroups.length - 1) || (remainder.length > 0);
      if (hasMoreAfter && c < _rackCols) c++;
    });

    // 나머지 타일은 빈칸 없이 연속으로 촘촘히 붙여서 배치
    remainder.forEach(tid => {
      if (c >= _rackCols) {
        if (r < RACK_ROWS - 1) {
          r++;
          c = 0;
        } else {
          _rackCols++;
        }
      }
      nextGrid[_cellKey(r, c)] = tid;
      c++;
    });

    _rackGrid = nextGrid;
  }

  /* ═══════════════════════════════════════════════════════════════════
     3. 초기화 & 생명주기
     ═══════════════════════════════════════════════════════════════════ */
  function init(container, onResult, context) {
    _container = container;
    _onResult = onResult;
    _context = context || {};
    _myId = String(_context.myId || 'host');
    _isDevMode = !!_context.isDevMode;
    _isHost = _isDevMode || !!_context.isHost || (typeof P2P !== 'undefined' && typeof P2P.isHost === 'function' && P2P.isHost());
    _devRacksByPlayer = {};
    _activeRackPlayerId = null;

    if (typeof P2P !== 'undefined' && typeof P2P.onMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
      P2P.onMessage(_onP2PMessage);
    }

    _pendingActionLock = false;
    _playedEventSeq = 0;
    _lastReportedTurnId = null;
    _lastNotifiedTurnKey = '';
    clearTimeout(_endTimer);
    clearTimeout(_turnChimeTimer);
    _endResultScheduled = false;
    _draftBaseSeq = -1;
    _undoStack = [];
    _rackGrid = {};
    _lastMinRackCols = _getMinRackCols();
    _rackCols = _lastMinRackCols;
    _remoteHover = null;
    _recentMovedIds = new Set();
    _tapSelected = null;
    _tableZoom = DEFAULT_TABLE_ZOOM;
    _tablePointers.clear();
    _pinchSession = null;
    _panSession = null;
    _suppressTableEmptyClickUntil = 0;
    _turnDeadlineMs = 0;
    _lastSyncedTimerSeq = -1;
    _lastWarnSec = -1;
    _cleanupPointerDrag();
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
        hasMelded: false,
        eliminated: false
      };
    });

    _renderShell();
    _bindGlobalPointerEvents();

    if (_isHost) {
      _setupInitialDeal();
    }
  }

  function destroy() {
    clearInterval(_turnTimer);
    clearTimeout(_botTimer);
    clearTimeout(_endTimer);
    clearTimeout(_recentMovedTimer);
    clearTimeout(_endTimer);
    clearTimeout(_turnChimeTimer);
    _endResultScheduled = false;
    clearTimeout(_resizeTimer);
    if (_resizeObserver) {
      try { _resizeObserver.disconnect(); } catch (_) {}
      _resizeObserver = null;
    }
    _unbindGlobalPointerEvents();
    _cleanupPointerDrag();
    _toggleHostMobileLayoutClass(false);
    _playedEventSeq = 0;
    _lastReportedTurnId = null;
    _lastNotifiedTurnKey = '';
    _remoteHover = null;
    _tapSelected = null;
    _tableZoom = DEFAULT_TABLE_ZOOM;
    _tablePointers.clear();
    _pinchSession = null;
    _panSession = null;
    _lastSyncedTimerSeq = -1;
    _lastWarnSec = -1;
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
    }
    if (_container) _container.innerHTML = '';
  }

  function _setupInitialDeal() {
    _devRacksByPlayer = {};
    _activeRackPlayerId = null;
    const { map, deck } = _buildDeck();
    _state.allTilesMap = map;
    _state.deck = deck;
    _state.tableGrid = {};
    _state.turnStartGrid = {};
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
    });

    _state.currentTurnIdx = Math.floor(Math.random() * _state.players.length);
    _state.eventSeq = (_state.eventSeq || 0) + 1;
    _state.lastEvent = {
      seq: _state.eventSeq,
      type: 'deal',
      actorId: _state.players[_state.currentTurnIdx] ? _state.players[_state.currentTurnIdx].id : null,
      count: INITIAL_HAND_SIZE
    };
    _bumpTurnTimerFields(TURN_SECONDS);

    _syncAndRender(true);
    _startTurnTimer(TURN_SECONDS);
  }

  function _getMyPlayer() {
    if (_isDevMode) {
      return _state.players[_state.currentTurnIdx] || _state.players.find(p => String(p.id) === _myId) || _state.players[0];
    }
    return _state.players.find(p => String(p.id) === _myId) || _state.players[0];
  }

  function _isMyTurn() {
    const cur = _state.players[_state.currentTurnIdx];
    return !_pendingActionLock && _state.phase === 'playing' && !!cur && (_isDevMode || String(cur.id) === _myId);
  }

  /* ═══════════════════════════════════════════════════════════════════
     4. 호스트 권위 액션 처리 & 실시간 P2P 라이브 테이블 중계
     ═══════════════════════════════════════════════════════════════════ */
  function _handleAction(payload, actorId) {
    if (!_isHost || !payload || _state.phase === 'gameover') return;
    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer || String(curPlayer.id) !== String(actorId)) return;

    const act = payload.action;

    // 1. 턴 확정
    if (act === 'commit_turn') {
      const check = _validateTurnCommit(
        _state.turnStartGrid,
        curPlayer.tiles,
        payload.tableGrid,
        curPlayer.hasMelded,
        _state.allTilesMap
      );
      if (!check.ok) {
        if (window.Sound && typeof Sound.playTileInvalid === 'function') Sound.playTileInvalid();
        _syncAndRender(false);
        return;
      }

      clearInterval(_turnTimer);
      clearTimeout(_botTimer);

      const wasFirstMeld = !curPlayer.hasMelded;
      _state.tableGrid = _cloneGrid(check.cleanGrid);
      _state.turnStartGrid = _cloneGrid(check.cleanGrid);
      curPlayer.tiles = check.nextHand;
      curPlayer.hasMelded = true;
      _state.consecutivePasses = 0;
      _state.lastPlayedTileIds = check.playedIds;
      _remoteHover = null;

      if (curPlayer.tiles.length === 0) {
        _finishGame(curPlayer, wasFirstMeld ? 'first_meld' : 'commit', check.playedIds.length);
        return;
      }

      _advanceTurn({
        type: wasFirstMeld ? 'first_meld' : 'commit',
        actorId: curPlayer.id,
        count: check.playedIds.length
      });
      return;
    }

    // 2. 타일 뽑기 / 패스 / 타임아웃 페널티 (진행 중이던 테이블 변경 원복 후 진행)
    if (act === 'draw_pass' || act === 'timeout_penalty') {
      clearInterval(_turnTimer);
      clearTimeout(_botTimer);

      _state.tableGrid = _cloneGrid(_state.turnStartGrid);
      _remoteHover = null;

      const drawCount = act === 'timeout_penalty' ? (payload.penaltyCount || 1) : 1;
      let drawnCount = 0;
      for (let i = 0; i < drawCount; i++) {
        if (_state.deck.length > 0) {
          curPlayer.tiles.push(_state.deck.pop());
          drawnCount++;
        }
      }
      _state.lastPlayedTileIds = [];

      if (drawnCount > 0) {
        _state.consecutivePasses = 0;
      } else {
        _state.consecutivePasses = (_state.consecutivePasses || 0) + 1;
        const aliveCount = _state.players.filter(p => !p.eliminated).length;
        if (_state.consecutivePasses >= aliveCount) {
          _finishGame(null, 'pass', 0);
          return;
        }
      }

      _advanceTurn({
        type: act === 'timeout_penalty' ? 'timeout' : (drawnCount > 0 ? 'draw' : 'pass'),
        actorId: curPlayer.id,
        count: drawnCount
      });
    }
  }

  function _advanceTurn(evMeta = null) {
    _state.roundCount++;
    _state.eventSeq = (_state.eventSeq || 0) + 1;
    _state.lastEvent = evMeta ? { seq: _state.eventSeq, ...evMeta } : { seq: _state.eventSeq, type: 'turn' };
    _state.turnStartGrid = _cloneGrid(_state.tableGrid);
    const len = _state.players.length;
    for (let i = 1; i <= len; i++) {
      const idx = (_state.currentTurnIdx + i) % len;
      if (!_state.players[idx].eliminated) {
        _state.currentTurnIdx = idx;
        break;
      }
    }
    _bumpTurnTimerFields(TURN_SECONDS);
    _syncAndRender(false);
    _startTurnTimer(TURN_SECONDS);
  }

  function _finishGame(directWinner, finalActionType = 'gameover', finalCount = 0, delayMs) {
    clearInterval(_turnTimer);
    clearTimeout(_botTimer);
    _state.phase = 'gameover';
    _state.turnRemainingSec = 0;
    _state.eventSeq = (_state.eventSeq || 0) + 1;
    _remoteHover = null;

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

    _state.lastEvent = {
      seq: _state.eventSeq,
      type: 'gameover',
      finalActionType,
      count: finalCount,
      winnerId: _state.winnerId
    };

    const iWon = winner && String(winner.id) === _myId;
    _syncAndRender(false);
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
    }, typeof delayMs === 'number' ? delayMs : 2800);
  }

  function _broadcastLiveTable(sfxKind = 'drop', movedTileIds = []) {
    if (!_isDevMode && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({
        type: 'tilerummy_live',
        actorId: _myId,
        tableGrid: _cloneGrid(_state.tableGrid),
        movedTileIds: [...movedTileIds],
        sfx: sfxKind
      });
    }
  }

  function _broadcastLiveHover(tiles, r, c) {
    if (_isDevMode || typeof P2P === 'undefined' || typeof P2P.send !== 'function') return;
    if (!tiles || tiles.length === 0) {
      if (_lastHoverKey !== '') {
        _lastHoverKey = '';
        P2P.send({ type: 'tilerummy_hover', actorId: _myId, tiles: null });
      }
      return;
    }
    const key = `${r},${c},${tiles.join('|')}`;
    const now = Date.now();
    if (key === _lastHoverKey || now - _lastHoverSendTs < 65) return;
    _lastHoverKey = key;
    _lastHoverSendTs = now;
    P2P.send({
      type: 'tilerummy_hover',
      actorId: _myId,
      tiles: [...tiles],
      r,
      c
    });
  }

  function _markRecentMoved(ids) {
    _recentMovedIds = new Set(ids || []);
    clearTimeout(_recentMovedTimer);
    if (_recentMovedIds.size > 0) {
      _recentMovedTimer = setTimeout(() => {
        _recentMovedIds = new Set();
        const area = document.getElementById('tr-table-grid');
        if (area) area.querySelectorAll('.is-fresh-drop').forEach(el => el.classList.remove('is-fresh-drop'));
      }, 520);
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     5. 턴 타이머 & 2D 그리드 전략 AI 봇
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
      const delay = 900 + Math.random() * 800;
      _botTimer = setTimeout(() => _executeBotTurn(curPlayer), delay);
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
        const dirty = _undoStack.length > 0;
        if (_isHost) {
          _cleanupPointerDrag();
          _handleAction({ action: 'timeout_penalty', penaltyCount: dirty ? 3 : 1 }, curPlayer.id);
        } else if (String(curPlayer.id) === _myId) {
          _cleanupPointerDrag();
          _dispatchAction({ action: 'timeout_penalty', penaltyCount: dirty ? 3 : 1 });
        }
      }
    }, 100);
  }

  function _executeBotTurn(bot) {
    if (_state.phase === 'gameover') return;
    const map = _state.allTilesMap;

    if (!bot.hasMelded) {
      const bestPlan = _findBestHandMelds(bot.tiles, map, true);
      if (bestPlan && bestPlan.totalPoints >= INITIAL_MELD_MIN_POINTS && bestPlan.melds.length > 0) {
        let nextGrid = _cloneGrid(_state.turnStartGrid);
        bestPlan.melds.forEach(mTiles => {
          nextGrid = _appendMeldToGrid(nextGrid, mTiles);
        });
        _handleAction({ action: 'commit_turn', tableGrid: nextGrid }, bot.id);
      } else {
        _handleAction({ action: 'draw_pass' }, bot.id);
      }
      return;
    }

    let melds = _extractMeldsFromGrid(_state.turnStartGrid).map(m => [...m.tiles]);
    let workHand = [...bot.tiles];
    let playedAny = false;
    let touchedExisting = false;
    let workGrid = _cloneGrid(_state.turnStartGrid);

    // 1. 손패만으로 새 세트 추가
    const handPlan = _findBestHandMelds(workHand, map, false);
    if (handPlan && handPlan.melds.length > 0) {
      const used = new Set();
      handPlan.melds.forEach(mTiles => {
        melds.push([...mTiles]);
        workGrid = _appendMeldToGrid(workGrid, mTiles);
        mTiles.forEach(id => used.add(id));
      });
      workHand = workHand.filter(id => !used.has(id));
      playedAny = true;
    }

    // 2. 기존 세트 확장
    let extended = true;
    while (extended && workHand.length > 0) {
      extended = false;
      for (let hi = 0; hi < workHand.length; hi++) {
        const tid = workHand[hi];
        let placed = false;
        for (let bi = 0; bi < melds.length; bi++) {
          const res = _validateMeld([...melds[bi], tid], map, false);
          if (res.valid) {
            melds[bi] = res.orderedTiles;
            workHand.splice(hi, 1);
            playedAny = true;
            touchedExisting = true;
            extended = true;
            placed = true;
            break;
          }
        }
        if (placed) break;
      }
    }

    // 3. 4장 이상 세트에서 1장 빌려 내 손패 2장과 새 세트 구성
    if (workHand.length >= 2) {
      let borrowed = true;
      while (borrowed && workHand.length >= 2) {
        borrowed = false;
        for (let bi = 0; bi < melds.length && !borrowed; bi++) {
          if (melds[bi].length < 4) continue;
          for (let ti = 0; ti < melds[bi].length && !borrowed; ti++) {
            const spareId = melds[bi][ti];
            const rem = melds[bi].filter((_, idx) => idx !== ti);
            const remRes = _validateMeld(rem, map, false);
            if (!remRes.valid) continue;

            for (let a = 0; a < workHand.length && !borrowed; a++) {
              for (let b = a + 1; b < workHand.length && !borrowed; b++) {
                const tRes = _validateMeld([spareId, workHand[a], workHand[b]], map, false);
                if (tRes.valid) {
                  melds[bi] = remRes.orderedTiles;
                  melds.push(tRes.orderedTiles);
                  const rmSet = new Set([workHand[a], workHand[b]]);
                  workHand = workHand.filter(id => !rmSet.has(id));
                  playedAny = true;
                  touchedExisting = true;
                  borrowed = true;
                }
              }
            }
          }
        }
      }
    }

    if (playedAny) {
      const candidateGrid = touchedExisting ? _layoutMeldsOnGrid(melds) : workGrid;
      const check = _validateTurnCommit(_state.turnStartGrid, bot.tiles, candidateGrid, true, map);
      if (check.ok) {
        _handleAction({ action: 'commit_turn', tableGrid: check.cleanGrid }, bot.id);
        return;
      }
    }

    _handleAction({ action: 'draw_pass' }, bot.id);
  }

  function _findBestHandMelds(handIds, map, prioritizePoints) {
    const candidates = _generateCandidateMelds(handIds, map);
    if (candidates.length === 0) return { melds: [], totalPoints: 0, totalCount: 0 };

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
      const res = _validateMeld(ids, map, false);
      if (!res.valid) return;
      const sig = [...res.orderedTiles].sort().join('|');
      if (seenSig.has(sig)) return;
      seenSig.add(sig);
      results.push({ tiles: res.orderedTiles, points: res.points });
    }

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
        for (let i = 0; i < n; i++)
          for (let j = i + 1; j < n; j++)
            for (let k = j + 1; k < n; k++)
              addIfValid([uniqueIds[i], uniqueIds[j], uniqueIds[k]]);
      }
      if (n >= 2 && jokers.length >= 1) {
        for (let i = 0; i < n; i++)
          for (let j = i + 1; j < n; j++)
            addIfValid([uniqueIds[i], uniqueIds[j], jokers[0]]);
      }
    });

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
     6. 내 턴 Undo / Reset & 포인터 드래그 + 320ms 꾹 누르기 묶음 들기
     ═══════════════════════════════════════════════════════════════════ */
  function _reconcileRackWithActiveDrag(handIds, forceSortRack = false) {
    if (!_pointerState) {
      _syncRackWithHand(handIds, forceSortRack);
      return;
    }

    const ps = _pointerState;
    if (_state.phase === 'gameover' || forceSortRack) {
      _cleanupPointerDrag();
      _syncRackWithHand(handIds, forceSortRack);
      return;
    }

    if (ps.dragging) {
      if (ps.source !== 'rack') {
        _cleanupPointerDrag();
        _syncRackWithHand(handIds, forceSortRack);
        return;
      }

      const handSet = new Set(handIds || []);
      if (!ps.liftedIds.every(tid => handSet.has(tid))) {
        _cleanupPointerDrag();
        _syncRackWithHand(handIds, forceSortRack);
        return;
      }

      // 드래그 시작 당시 랙 배치를 복원해 들고 있는 카드가 중복 복구되지 않게 동기화
      if (ps.savedRack) {
        _rackGrid = _cloneGrid(ps.savedRack);
      }
      _syncRackWithHand(handIds, false);

      ps.savedTable = _cloneGrid(_state.tableGrid);
      ps.savedRack = _cloneGrid(_rackGrid);
      ps.lastHoverCellKey = '';

      const liftedSet = new Set(ps.liftedIds);
      const nextCells = [];
      for (const tid of ps.liftedIds) {
        let foundKey = null;
        for (const k of Object.keys(_rackGrid)) {
          if (_rackGrid[k] === tid) {
            foundKey = k;
            break;
          }
        }
        if (foundKey) {
          const [rr, cc] = foundKey.split(',').map(Number);
          nextCells.push({ r: rr, c: cc, id: tid });
          delete _rackGrid[foundKey];
        }
      }
      if (nextCells.length !== liftedSet.size) {
        _rackGrid = ps.savedRack;
        _cleanupPointerDrag();
        return;
      }
      ps.liftedCells = nextCells;
      return;
    }

    _syncRackWithHand(handIds, forceSortRack);
    if (ps.source === 'rack') {
      if (_rackGrid[_cellKey(ps.r, ps.c)] !== ps.tileId) {
        let relocated = false;
        for (const k of Object.keys(_rackGrid)) {
          if (_rackGrid[k] === ps.tileId) {
            const [rr, cc] = k.split(',').map(Number);
            ps.r = rr;
            ps.c = cc;
            relocated = true;
            break;
          }
        }
        if (!relocated) _cleanupPointerDrag();
      }
    } else if (ps.source === 'table') {
      if (!_isMyTurn() || _state.tableGrid[_cellKey(ps.r, ps.c)] !== ps.tileId) {
        _cleanupPointerDrag();
      }
    }
  }

  function _ensureTurnDraftBase(forceSortRack = false) {
    const me = _getMyPlayer();
    if (!me) return;

    if (_isDevMode) {
      const nextPid = String(me.id);
      if (_activeRackPlayerId !== nextPid) {
        if (_activeRackPlayerId !== null) {
          _devRacksByPlayer[_activeRackPlayerId] = {
            rackGrid: _cloneGrid(_rackGrid),
            rackCols: _rackCols,
            sortMode: _rackSortMode
          };
        }
        _cleanupPointerDrag();
        _activeRackPlayerId = nextPid;
        const saved = _devRacksByPlayer[nextPid];
        if (saved) {
          _rackGrid = _cloneGrid(saved.rackGrid);
          _rackCols = saved.rackCols || _getMinRackCols();
          _rackSortMode = saved.sortMode || 'color';
          _updateSortButtons();
        } else {
          _rackGrid = {};
          _rackCols = _getMinRackCols();
          _rackSortMode = 'color';
          _updateSortButtons();
          forceSortRack = true;
        }
        _draftBaseSeq = -1;
      }
    }

    if (_draftBaseSeq !== _state.eventSeq) {
      _draftBaseSeq = _state.eventSeq;
      _turnStartHandSet = new Set(me.tiles);
      _turnStartGridIds = new Set(_getGridTileIds(_state.turnStartGrid));
      _undoStack = [];
      _tapSelected = null;
      _reconcileRackWithActiveDrag(me.tiles, forceSortRack);
    } else if (!_isMyTurn()) {
      // 상대 턴이어도 내 랙의 타일 수 변경(드로우 등)만 동기화하며 사용자 수동 배치는 유지!
      _reconcileRackWithActiveDrag(me.tiles, false);
    }
  }

  function _pushUndo() {
    _undoStack.push({
      tableGrid: _cloneGrid(_state.tableGrid),
      rackGrid: _cloneGrid(_rackGrid)
    });
    if (_undoStack.length > 50) _undoStack.shift();
  }

  function _undoLastMove() {
    if (!_isMyTurn() || _undoStack.length === 0) return;
    const prev = _undoStack.pop();
    _state.tableGrid = prev.tableGrid;
    _rackGrid = prev.rackGrid;
    _tapSelected = null;
    if (window.Sound && typeof Sound.playTileReset === 'function') Sound.playTileReset();
    _broadcastLiveTable('reset', []);
    _renderAllBoards();
  }

  function _resetTurnBoard() {
    if (!_isMyTurn() || _undoStack.length === 0) return;
    _state.tableGrid = _cloneGrid(_state.turnStartGrid);
    _syncRackWithHand([..._turnStartHandSet], false);
    _undoStack = [];
    _tapSelected = null;
    if (window.Sound && typeof Sound.playTileReset === 'function') Sound.playTileReset();
    _broadcastLiveTable('reset', []);
    _renderAllBoards();
  }

  function _onWindowResize() {
    clearTimeout(_resizeTimer);
    _resizeTimer = setTimeout(() => {
      if (!_container || _pointerState) return;
      const nextMinCols = _getMinRackCols();
      if (nextMinCols !== _lastMinRackCols) {
        _syncRackWithHand(_getGridTileIds(_rackGrid), false);
        _renderRackGrid();
      } else {
        _updateDynamicRackScale();
      }
      _updateDynamicTableScale();
    }, 120);
  }

  function _bindGlobalPointerEvents() {
    window.addEventListener('pointermove', _onWindowPointerMove, { passive: false });
    window.addEventListener('pointerup', _onWindowPointerUp);
    window.addEventListener('pointercancel', _onWindowPointerCancel);
    window.addEventListener('resize', _onWindowResize);
  }

  function _unbindGlobalPointerEvents() {
    window.removeEventListener('pointermove', _onWindowPointerMove);
    window.removeEventListener('pointerup', _onWindowPointerUp);
    window.removeEventListener('pointercancel', _onWindowPointerCancel);
    window.removeEventListener('resize', _onWindowResize);
  }

  function _stopEdgeAutoScroll() {
    if (_autoScrollRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(_autoScrollRaf);
    }
    _autoScrollRaf = null;
  }

  function _startEdgeAutoScroll() {
    if (_autoScrollRaf || typeof requestAnimationFrame !== 'function') return;
    const tick = () => {
      const ps = _pointerState;
      if (!ps || !ps.dragging) {
        _autoScrollRaf = null;
        return;
      }

      const hit = _getDragHitPoint(ps, ps.curX, ps.curY);
      const tScroll = document.getElementById('tr-table-scroll');
      if (tScroll && typeof tScroll.getBoundingClientRect === 'function') {
        const r = tScroll.getBoundingClientRect();
        if (hit.x >= r.left - 14 && hit.x <= r.right + 14 && hit.y >= r.top - 14 && hit.y <= r.bottom + 14) {
          const edge = 30;
          if (hit.x < r.left + edge && tScroll.scrollLeft > 0) {
            tScroll.scrollLeft = Math.max(0, tScroll.scrollLeft - 8);
          } else if (hit.x > r.right - edge && tScroll.scrollLeft + tScroll.clientWidth < tScroll.scrollWidth) {
            tScroll.scrollLeft += 8;
          }
          if (hit.y < r.top + edge && tScroll.scrollTop > 0) {
            tScroll.scrollTop = Math.max(0, tScroll.scrollTop - 7);
          } else if (hit.y > r.bottom - edge && tScroll.scrollTop + tScroll.clientHeight < tScroll.scrollHeight) {
            tScroll.scrollTop += 7;
          }
        }
      }

      const rScroll = document.getElementById('tr-rack-scroll');
      if (rScroll && typeof rScroll.getBoundingClientRect === 'function') {
        const r = rScroll.getBoundingClientRect();
        if (hit.y >= r.top - 14 && hit.y <= r.bottom + 14) {
          const edge = 28;
          if (hit.x >= r.left - 12 && hit.x < r.left + edge && rScroll.scrollLeft > 0) {
            rScroll.scrollLeft = Math.max(0, rScroll.scrollLeft - 8);
          } else if (hit.x <= r.right + 12 && hit.x > r.right - edge && rScroll.scrollLeft + rScroll.clientWidth < rScroll.scrollWidth) {
            rScroll.scrollLeft += 8;
          }
        }
      }

      _autoScrollRaf = requestAnimationFrame(tick);
    };
    _autoScrollRaf = requestAnimationFrame(tick);
  }

  function _getDragHitPoint(ps, clientX, clientY) {
    if (!ps || !ps.isTouch) return { x: clientX, y: clientY };
    return { x: clientX, y: clientY - 40 };
  }

  function _cleanupPointerDrag() {
    _stopEdgeAutoScroll();
    if (_pointerState && _pointerState.longPressTimer) {
      clearTimeout(_pointerState.longPressTimer);
    }
    _pointerState = null;
    if (_dragGhostEl && _dragGhostEl.parentNode) {
      _dragGhostEl.parentNode.removeChild(_dragGhostEl);
    }
    _dragGhostEl = null;
    _clearDropPreviewClasses();
  }

  function _abortTilePointerForPinch() {
    const ps = _pointerState;
    if (!ps) return;
    if (ps.longPressTimer) {
      clearTimeout(ps.longPressTimer);
      ps.longPressTimer = null;
    }
    if (ps.dragging) {
      _state.tableGrid = ps.savedTable;
      _rackGrid = ps.savedRack;
      if (ps.source === 'table' && _isMyTurn()) {
        _broadcastLiveHover(null);
        _broadcastLiveTable('reset', []);
      }
      _cleanupPointerDrag();
      _renderAllBoards();
    } else {
      _cleanupPointerDrag();
    }
  }

  function _updateZoomPill() {
    // 확대/축소 버튼 제거됨 (모바일 2손가락 핀치 줌 + 더블탭 + Ctrl+휠 사용)
  }

  function _clearPinchTransform() {
    const gridEl = document.getElementById('tr-table-grid');
    if (gridEl) {
      gridEl.style.transform = '';
      gridEl.style.transformOrigin = '';
      gridEl.style.willChange = '';
    }
  }

  function _commitPinchSession() {
    if (!_pinchSession) return;
    const ps = _pinchSession;
    _pinchSession = null;
    _clearPinchTransform();

    const scrollBox = document.getElementById('tr-table-scroll');
    const nextZoom = Math.max(MIN_TABLE_ZOOM, Math.min(MAX_TABLE_ZOOM, Math.round((ps.liveZoom || ps.startZoom) * 100) / 100));
    _tableZoom = nextZoom;
    _updateDynamicTableScale();

    if (scrollBox) {
      const rect = typeof scrollBox.getBoundingClientRect === 'function'
        ? scrollBox.getBoundingClientRect()
        : { left: 0, top: 0 };
      const ratio = nextZoom / Math.max(0.1, ps.startZoom);
      scrollBox.scrollLeft = Math.max(0, ps.contentX * ratio - (ps.lastMidX - rect.left));
      scrollBox.scrollTop = Math.max(0, ps.contentY * ratio - (ps.lastMidY - rect.top));
    }
  }

  function _setTableZoom(targetZoom, anchorClientX, anchorClientY) {
    const scrollBox = document.getElementById('tr-table-scroll');
    const prevZoom = _tableZoom;
    const nextZoom = Math.max(MIN_TABLE_ZOOM, Math.min(MAX_TABLE_ZOOM, Math.round(targetZoom * 100) / 100));
    if (Math.abs(nextZoom - prevZoom) < 0.005) return;

    let relX = 0;
    let relY = 0;
    let contentX = 0;
    let contentY = 0;
    if (scrollBox && typeof scrollBox.getBoundingClientRect === 'function') {
      const rect = scrollBox.getBoundingClientRect();
      relX = typeof anchorClientX === 'number' ? (anchorClientX - rect.left) : rect.width / 2;
      relY = typeof anchorClientY === 'number' ? (anchorClientY - rect.top) : rect.height / 2;
      contentX = relX + (scrollBox.scrollLeft || 0);
      contentY = relY + (scrollBox.scrollTop || 0);
    }

    _tableZoom = nextZoom;
    _updateDynamicTableScale();

    if (scrollBox) {
      const ratio = nextZoom / Math.max(0.1, prevZoom);
      scrollBox.scrollLeft = Math.max(0, contentX * ratio - relX);
      scrollBox.scrollTop = Math.max(0, contentY * ratio - relY);
    }
  }

  function _resetTableZoom() {
    _tableZoom = DEFAULT_TABLE_ZOOM;
    _pinchSession = null;
    _panSession = null;
    _clearPinchTransform();
    _updateDynamicTableScale();
    const scrollBox = document.getElementById('tr-table-scroll');
    if (scrollBox) {
      scrollBox.scrollLeft = 0;
      scrollBox.scrollTop = 0;
    }
  }

  function _onTableScrollPointerDownCapture(e) {
    if (_state.phase === 'gameover') return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;

    const scrollBox = document.getElementById('tr-table-scroll');
    const gridEl = document.getElementById('tr-table-grid');
    if (!scrollBox) return;

    _tablePointers.set(e.pointerId, {
      x: e.clientX,
      y: e.clientY,
      type: e.pointerType || 'touch'
    });

    if (_tablePointers.size >= 2) {
      _abortTilePointerForPinch();
      _panSession = null;
      _suppressTableEmptyClickUntil = Date.now() + 340;

      const pts = Array.from(_tablePointers.values()).slice(0, 2);
      const startDist = Math.max(12, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const rect = typeof scrollBox.getBoundingClientRect === 'function'
        ? scrollBox.getBoundingClientRect()
        : { left: 0, top: 0 };
      const gridRect = (gridEl && typeof gridEl.getBoundingClientRect === 'function')
        ? gridEl.getBoundingClientRect()
        : rect;

      if (gridEl) {
        gridEl.style.transformOrigin = '0 0';
        gridEl.style.willChange = 'transform';
      }

      _pinchSession = {
        startDist,
        startZoom: _tableZoom,
        liveZoom: _tableZoom,
        midX,
        midY,
        lastMidX: midX,
        lastMidY: midY,
        ox: midX - gridRect.left,
        oy: midY - gridRect.top,
        contentX: (midX - rect.left) + (scrollBox.scrollLeft || 0),
        contentY: (midY - rect.top) + (scrollBox.scrollTop || 0)
      };
      return;
    }

    // 1손가락: 드래그 가능한 내/턴 타일이 아닌 빈 공간(또는 확대 시 잠긴 영역) 누르면 이동 준비
    const tileBtn = (e.target && typeof e.target.closest === 'function') ? e.target.closest('.tr-tile') : null;
    const isDraggableTile = tileBtn && !tileBtn.hasAttribute('data-non-drag') && _isMyTurn();
    if (!isDraggableTile) {
      _panSession = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: false
      };
    }
  }

  function _onTilePointerDown(e, source, r, c, tileId) {
    if (_state.phase === 'gameover' || _pendingActionLock) return;
    if (e.button !== undefined && e.button !== 0) return;
    if (_pinchSession || _tablePointers.size >= 2) return;

    const myTurn = _isMyTurn();
    const me = _getMyPlayer();

    if (source === 'table') {
      if (!myTurn) return;
      if (me && !me.hasMelded && _turnStartGridIds.has(tileId)) {
        if (window.Sound && typeof Sound.playTileInvalid === 'function') Sound.playTileInvalid();
        _pulseScoreMeter();
        return;
      }
    }

    e.preventDefault();
    e.stopPropagation();

    // 손/마우스로 타일을 집는 순간 즉시 0ms 세라믹 터치 효과음 재생!
    if (window.Sound && typeof Sound.playTilePickup === 'function') {
      Sound.playTilePickup(false);
    }

    const isTouch = e.pointerType === 'touch';
    const ps = {
      pointerId: e.pointerId,
      isTouch,
      source,
      r,
      c,
      tileId,
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      dragging: false,
      isGroup: false,
      pickupSfxPlayed: true,
      liftedCells: [],    // [{ r, c, id }]
      liftedIds: [],      // [id]
      anchorOffset: 0,    // 잡은 타일이 묶음 내 몇 번째인지
      savedTable: null,
      savedRack: null,
      lastHoverCellKey: '',
      longPressTimer: null
    };

    // 320ms 꾹 누르기 -> 옆에 연결된 타일 묶음 전부 한 번에 들기!
    ps.longPressTimer = setTimeout(() => {
      if (!_pointerState || _pointerState !== ps || ps.dragging) return;
      _beginDragFromPointerState(ps, true);
    }, LONG_PRESS_MS);

    _pointerState = ps;
  }

  function _beginDragFromPointerState(ps, pickGroup) {
    if (ps.dragging) return;
    if (ps.longPressTimer) {
      clearTimeout(ps.longPressTimer);
      ps.longPressTimer = null;
    }

    if (ps.source === 'table' && (!_isMyTurn() || _state.phase !== 'playing')) {
      _cleanupPointerDrag();
      return;
    }

    const me = _getMyPlayer();
    const lockedSet = (ps.source === 'table' && me && !me.hasMelded) ? _turnStartGridIds : null;
    const grid = ps.source === 'table' ? _state.tableGrid : _rackGrid;
    const maxCols = ps.source === 'table' ? GRID_COLS : _rackCols;

    if (grid[_cellKey(ps.r, ps.c)] !== ps.tileId) {
      let found = false;
      if (ps.source === 'rack') {
        for (const k of Object.keys(grid)) {
          if (grid[k] === ps.tileId) {
            const [rr, cc] = k.split(',').map(Number);
            ps.r = rr;
            ps.c = cc;
            found = true;
            break;
          }
        }
      }
      if (!found) {
        _cleanupPointerDrag();
        return;
      }
    }

    let cells = [{ r: ps.r, c: ps.c, id: ps.tileId }];
    let anchorOffset = 0;

    if (pickGroup) {
      const seg = _getConnectedSegment(grid, ps.r, ps.c, maxCols, lockedSet, true);
      if (seg && seg.cells.length > 1) {
        cells = seg.cells;
        anchorOffset = 0; // 잡은 타일이 묶음의 맨 왼쪽 시작점이 되어 오른쪽이 뒤따름
        ps.isGroup = true;
      }
    } else if (_tapSelected && _tapSelected.source === ps.source && _tapSelected.tileIds.includes(ps.tileId) && _tapSelected.tileIds.length > 1) {
      cells = _tapSelected.originCells;
      anchorOffset = Math.max(0, cells.findIndex(x => x.id === ps.tileId));
      ps.isGroup = true;
    }

    ps.dragging = true;
    ps.liftedCells = cells;
    ps.liftedIds = cells.map(x => x.id);
    ps.anchorOffset = anchorOffset;
    ps.savedTable = _cloneGrid(_state.tableGrid);
    ps.savedRack = _cloneGrid(_rackGrid);
    _tapSelected = null;

    // 원래 그리드에서 들어 올리기 (+ 테이블 중간 타일을 뺐을 때 나머지가 유효하면 자동 합치기)
    cells.forEach(cell => {
      delete grid[_cellKey(cell.r, cell.c)];
    });
    if (ps.source === 'table') {
      _autoCollapseTableGapAfterRemoval(ps.savedTable, _state.tableGrid, cells);
    }

    if (ps.isGroup) {
      if (ps.isTouch && pickGroup && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try { navigator.vibrate(14); } catch (_) {}
      }
      if (window.Sound && typeof Sound.playTileGroupPickup === 'function') Sound.playTileGroupPickup(false);
    } else if (!ps.pickupSfxPlayed) {
      if (window.Sound && typeof Sound.playTilePickup === 'function') Sound.playTilePickup(false);
    }

    // 테이블에서 집은 경우 즉시 실시간 중계!
    if (ps.source === 'table' && _isMyTurn()) {
      _broadcastLiveTable(ps.isGroup ? 'group_pickup' : 'pickup', []);
      _broadcastLiveHover(ps.liftedIds, ps.r, ps.c - anchorOffset);
    }

    _renderAllBoards();
    _createDragGhost(ps);
    _updateDragGhostPosition(ps);
    _startEdgeAutoScroll();
  }

  function _createDragGhost(ps) {
    if (_dragGhostEl && _dragGhostEl.parentNode) _dragGhostEl.parentNode.removeChild(_dragGhostEl);
    const ghost = document.createElement('div');
    ghost.className = `tr-drag-ghost ${ps.isGroup ? 'is-group-lift' : ''}`;
    ghost.innerHTML = ps.liftedIds.map(id => _renderTileInnerHtml(id, false)).join('');
    document.body.appendChild(ghost);
    _dragGhostEl = ghost;
  }

  function _updateDragGhostPosition(ps) {
    if (!_dragGhostEl) return;
    const liftY = ps.isTouch ? -40 : -10;
    const winW = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1200;
    const winH = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 800;
    const tileW = winW <= 640 ? 34 : 44;
    const tileH = winW <= 640 ? 46 : 60;
    const ghostW = ps.liftedIds.length * tileW;
    const rawX = Math.round(ps.curX - ((ps.anchorOffset + 0.5) * tileW));
    const rawY = Math.round(ps.curY + liftY - Math.round(tileH / 2));
    const clampedX = Math.max(4, Math.min(Math.max(4, winW - ghostW - 4), rawX));
    const clampedY = Math.max(4, Math.min(Math.max(4, winH - tileH - 4), rawY));
    _dragGhostEl.style.transform = `translate3d(${clampedX}px, ${clampedY}px, 0)`;
  }

  function _hitTestGridUnderPoint(clientX, clientY, anchorOffset, blockLen, isTouch = false) {
    const pad = isTouch ? 14 : 8;
    const checkZone = (elId, zoneName, rows, cols) => {
      const el = document.getElementById(elId);
      if (!el || typeof el.getBoundingClientRect !== 'function') return null;
      const rect = el.getBoundingClientRect();
      if (clientX < rect.left - pad || clientX > rect.right + pad || clientY < rect.top - pad || clientY > rect.bottom + pad) {
        return null;
      }
      const cellW = rect.width / cols;
      const cellH = rect.height / rows;
      const rawR = Math.floor((clientY - rect.top) / cellH);
      const rawC = Math.floor((clientX - rect.left) / cellW);
      const r = Math.max(0, Math.min(rows - 1, rawR));
      const c = Math.max(0, Math.min(cols - blockLen, rawC - anchorOffset));
      return { zone: zoneName, r, c };
    };

    return checkZone('tr-table-grid', 'table', GRID_ROWS, GRID_COLS) ||
           checkZone('tr-rack-grid', 'rack', RACK_ROWS, _rackCols);
  }

  function _clearDropPreviewClasses() {
    const tg = document.getElementById('tr-table-grid');
    const rg = document.getElementById('tr-rack-grid');
    [tg, rg].forEach(g => {
      if (!g) return;
      g.querySelectorAll('.is-drop-ok, .is-drop-bad').forEach(el => {
        el.classList.remove('is-drop-ok', 'is-drop-bad');
      });
    });
  }

  function _resolveDropAtHit(hit, ps) {
    if (!hit) return null;
    const myTurn = _isMyTurn();
    const me = _getMyPlayer();

    if (hit.zone === 'table') {
      if (!myTurn) return null;
      const lockedSet = (me && !me.hasMelded) ? _turnStartGridIds : null;
      return _placeBlockOnGrid(_state.tableGrid, GRID_ROWS, GRID_COLS, hit.r, hit.c, ps.liftedIds, lockedSet, false, null, _state.allTilesMap);
    }

    if (hit.zone === 'rack') {
      // 기존 테이블 타일(이번 턴 시작부터 있던 타일)은 내 랙으로 가져갈 수 없음
      if (ps.liftedIds.some(tid => _turnStartGridIds.has(tid))) return null;
      const origSingle = (ps.source === 'rack' && ps.liftedIds.length === 1) ? ps.liftedCells[0] : null;
      return _placeBlockOnGrid(_rackGrid, RACK_ROWS, _rackCols, hit.r, hit.c, ps.liftedIds, null, true, origSingle, null);
    }
    return null;
  }

  function _canDropAtHit(hit, ps) {
    return !!_resolveDropAtHit(hit, ps);
  }

  function _onWindowPointerMove(e) {
    if (_tablePointers.has(e.pointerId)) {
      _tablePointers.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        type: e.pointerType || 'touch'
      });
    }

    if (_pinchSession && _tablePointers.size >= 2) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      const gridEl = document.getElementById('tr-table-grid');
      const pts = Array.from(_tablePointers.values()).slice(0, 2);
      const curDist = Math.max(12, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
      const curMidX = (pts[0].x + pts[1].x) / 2;
      const curMidY = (pts[0].y + pts[1].y) / 2;

      const rawZoom = _pinchSession.startZoom * (curDist / _pinchSession.startDist);
      const nextZoom = Math.max(MIN_TABLE_ZOOM, Math.min(MAX_TABLE_ZOOM, rawZoom));
      _pinchSession.liveZoom = nextZoom;
      _pinchSession.lastMidX = curMidX;
      _pinchSession.lastMidY = curMidY;

      if (gridEl) {
        const ratio = nextZoom / Math.max(0.1, _pinchSession.startZoom);
        const dx = curMidX - _pinchSession.midX;
        const dy = curMidY - _pinchSession.midY;
        const tx = _pinchSession.ox * (1 - ratio) + dx;
        const ty = _pinchSession.oy * (1 - ratio) + dy;
        gridEl.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${ratio.toFixed(4)})`;
      }
      return;
    }

    if (_panSession && _panSession.pointerId === e.pointerId) {
      const dist = Math.hypot(e.clientX - _panSession.startX, e.clientY - _panSession.startY);
      const scrollBox = document.getElementById('tr-table-scroll');
      if (scrollBox && dist >= 6) {
        const canPan = (_tableZoom > 1.01)
          || ((scrollBox.scrollWidth || 0) > (scrollBox.clientWidth || 0) + 2)
          || ((scrollBox.scrollHeight || 0) > (scrollBox.clientHeight || 0) + 2);
        if (canPan) {
          _panSession.moved = true;
          if (typeof e.preventDefault === 'function') e.preventDefault();
          const dx = e.clientX - _panSession.lastX;
          const dy = e.clientY - _panSession.lastY;
          scrollBox.scrollLeft = Math.max(0, (scrollBox.scrollLeft || 0) - dx);
          scrollBox.scrollTop = Math.max(0, (scrollBox.scrollTop || 0) - dy);
        }
      }
      _panSession.lastX = e.clientX;
      _panSession.lastY = e.clientY;
      return;
    }

    const ps = _pointerState;
    if (!ps || (ps.pointerId !== undefined && e.pointerId !== ps.pointerId)) return;

    ps.curX = e.clientX;
    ps.curY = e.clientY;

    if (!ps.dragging) {
      const dist = Math.hypot(ps.curX - ps.startX, ps.curY - ps.startY);
      const threshold = ps.isTouch ? TOUCH_DRAG_THRESHOLD_PX : DRAG_THRESHOLD_PX;
      if (dist >= threshold) {
        _beginDragFromPointerState(ps, false);
      } else {
        return;
      }
    }

    e.preventDefault();
    _updateDragGhostPosition(ps);

    const hitPt = _getDragHitPoint(ps, ps.curX, ps.curY);
    const hit = _hitTestGridUnderPoint(hitPt.x, hitPt.y, ps.anchorOffset, ps.liftedIds.length, ps.isTouch);
    const hoverKey = hit ? `${hit.zone}:${hit.r},${hit.c}` : '';

    if (hoverKey !== ps.lastHoverCellKey) {
      ps.lastHoverCellKey = hoverKey;
      _clearDropPreviewClasses();

      if (hit) {
        const resolved = _resolveDropAtHit(hit, ps);
        const ok = !!resolved;
        const previewC = resolved ? resolved.startC : hit.c;
        const gridEl = document.getElementById(hit.zone === 'table' ? 'tr-table-grid' : 'tr-rack-grid');
        if (gridEl) {
          for (let i = 0; i < ps.liftedIds.length; i++) {
            const cellEl = gridEl.querySelector(`[data-rc="${hit.r},${previewC + i}"]`);
            if (cellEl) cellEl.classList.add(ok ? 'is-drop-ok' : 'is-drop-bad');
          }
        }
        if (window.Sound && typeof Sound.playTileSlide === 'function') Sound.playTileSlide();
        if (hit.zone === 'table' && _isMyTurn()) {
          _broadcastLiveHover(ps.liftedIds, hit.r, previewC);
        } else if (_isMyTurn()) {
          _broadcastLiveHover(null);
        }
      } else if (_isMyTurn()) {
        _broadcastLiveHover(null);
      }
    }
  }

  function _onWindowPointerUp(e) {
    if (e && e.pointerId !== undefined) {
      _tablePointers.delete(e.pointerId);
    }
    if (_pinchSession) {
      _suppressTableEmptyClickUntil = Date.now() + 300;
      if (_tablePointers.size < 2) _commitPinchSession();
    }
    if (_panSession && e && _panSession.pointerId === e.pointerId) {
      if (_panSession.moved) {
        _suppressTableEmptyClickUntil = Date.now() + 260;
      } else if (!_tapSelected && e.pointerType === 'touch') {
        const now = Date.now();
        if (now - _lastEmptyTapTs < 300) {
          _lastEmptyTapTs = 0;
          _suppressTableEmptyClickUntil = now + 260;
          const targetZ = Math.abs(_tableZoom - DEFAULT_TABLE_ZOOM) > 0.08 ? DEFAULT_TABLE_ZOOM : 0.65;
          _setTableZoom(targetZ, e.clientX, e.clientY);
        } else {
          _lastEmptyTapTs = now;
        }
      }
      _panSession = null;
    }

    const ps = _pointerState;
    if (!ps || (ps.pointerId !== undefined && e.pointerId !== ps.pointerId)) return;

    if (ps.longPressTimer) {
      clearTimeout(ps.longPressTimer);
      ps.longPressTimer = null;
    }

    if (!ps.dragging) {
      // 짧은 탭 -> 선택 / 같은 타일 재탭 시 연결 묶음 전체 선택
      _handleQuickTapTile(ps.source, ps.r, ps.c, ps.tileId);
      _cleanupPointerDrag();
      return;
    }

    const hitPt = _getDragHitPoint(ps, e.clientX, e.clientY);
    const hit = _hitTestGridUnderPoint(hitPt.x, hitPt.y, ps.anchorOffset, ps.liftedIds.length, ps.isTouch);
    const placed = _resolveDropAtHit(hit, ps);
    const myTurn = _isMyTurn();

    if (myTurn) _broadcastLiveHover(null);

    if (placed && hit) {
      if (hit.zone === 'table') {
        _undoStack.push({ tableGrid: ps.savedTable, rackGrid: ps.savedRack });
        if (_undoStack.length > 50) _undoStack.shift();
        _state.tableGrid = placed.grid;
        _markRecentMoved(ps.liftedIds);
        if (window.Sound && typeof Sound.playTileDrop === 'function') Sound.playTileDrop(ps.liftedIds.length, false);
        _broadcastLiveTable('drop', ps.liftedIds);
      } else {
        if (ps.source === 'table' && myTurn) {
          _undoStack.push({ tableGrid: ps.savedTable, rackGrid: ps.savedRack });
          if (_undoStack.length > 50) _undoStack.shift();
          _broadcastLiveTable('drop', []);
        }
        _rackGrid = placed.grid;
        if (window.Sound && typeof Sound.playTileDrop === 'function') Sound.playTileDrop(ps.liftedIds.length, false);
      }
    } else {
      // 원위치 복귀
      _state.tableGrid = ps.savedTable;
      _rackGrid = ps.savedRack;
      if (window.Sound && typeof Sound.playTileInvalid === 'function') Sound.playTileInvalid();
      if (ps.source === 'table' && myTurn) {
        _broadcastLiveTable('reset', []);
      }
    }

    _cleanupPointerDrag();
    _renderAllBoards();
  }

  function _onWindowPointerCancel(e) {
    if (e && e.pointerId !== undefined) {
      _tablePointers.delete(e.pointerId);
    } else {
      _tablePointers.clear();
    }
    if (_pinchSession && _tablePointers.size < 2) _commitPinchSession();
    _panSession = null;

    const ps = _pointerState;
    if (!ps) return;
    if (ps.dragging) {
      _state.tableGrid = ps.savedTable;
      _rackGrid = ps.savedRack;
      if (_isMyTurn()) {
        _broadcastLiveHover(null);
        if (ps.source === 'table') _broadcastLiveTable('reset', []);
      }
    }
    _cleanupPointerDrag();
    _renderAllBoards();
  }

  function _handleQuickTapTile(source, r, c, tileId) {
    const me = _getMyPlayer();
    const lockedSet = (source === 'table' && me && !me.hasMelded) ? _turnStartGridIds : null;
    const grid = source === 'table' ? _state.tableGrid : _rackGrid;
    const maxCols = source === 'table' ? GRID_COLS : _rackCols;

    if (_tapSelected && _tapSelected.source === source && _tapSelected.tileIds.length === 1 && _tapSelected.tileIds[0] === tileId) {
      // 같은 타일 한 번 더 탭 -> 선택한 타일부터 그 오른쪽 끝 묶음 선택
      const seg = _getConnectedSegment(grid, r, c, maxCols, lockedSet, true);
      if (seg && seg.cells.length > 1) {
        _tapSelected = { source, tileIds: seg.tileIds, originCells: seg.cells };
        if (window.Sound && typeof Sound.playTileGroupPickup === 'function') Sound.playTileGroupPickup(false);
      } else {
        _tapSelected = null;
      }
    } else if (_tapSelected && _tapSelected.tileIds.includes(tileId)) {
      _tapSelected = null;
    } else {
      _tapSelected = { source, tileIds: [tileId], originCells: [{ r, c, id: tileId }] };
    }
    _renderAllBoards();
  }

  function _onEmptyCellClick(zone, r, c) {
    if (zone === 'table' && Date.now() < _suppressTableEmptyClickUntil) return;
    if (!_tapSelected || _state.phase === 'gameover' || _pendingActionLock) return;
    const myTurn = _isMyTurn();
    const me = _getMyPlayer();
    const sel = _tapSelected;

    if (zone === 'table' && !myTurn) return;
    if (zone === 'rack' && sel.tileIds.some(tid => _turnStartGridIds.has(tid))) {
      if (window.Sound && typeof Sound.playTileInvalid === 'function') Sound.playTileInvalid();
      return;
    }

    const savedTable = _cloneGrid(_state.tableGrid);
    const savedRack = _cloneGrid(_rackGrid);
    const srcGrid = sel.source === 'table' ? _state.tableGrid : _rackGrid;
    sel.originCells.forEach(cell => delete srcGrid[_cellKey(cell.r, cell.c)]);
    if (sel.source === 'table') {
      _autoCollapseTableGapAfterRemoval(savedTable, _state.tableGrid, sel.originCells);
    }

    let placed = null;
    if (zone === 'table') {
      const lockedSet = (me && !me.hasMelded) ? _turnStartGridIds : null;
      placed = _placeBlockOnGrid(_state.tableGrid, GRID_ROWS, GRID_COLS, r, c, sel.tileIds, lockedSet, false, null, _state.allTilesMap);
      if (placed) {
        _undoStack.push({ tableGrid: savedTable, rackGrid: savedRack });
        _state.tableGrid = placed.grid;
        _markRecentMoved(sel.tileIds);
        if (window.Sound && typeof Sound.playTileDrop === 'function') Sound.playTileDrop(sel.tileIds.length, false);
        _broadcastLiveTable('drop', sel.tileIds);
      }
    } else {
      placed = _placeBlockOnGrid(_rackGrid, RACK_ROWS, _rackCols, r, c, sel.tileIds, null, false, null);
      if (placed) {
        if (sel.source === 'table' && myTurn) {
          _undoStack.push({ tableGrid: savedTable, rackGrid: savedRack });
          _broadcastLiveTable('drop', []);
        }
        _rackGrid = placed.grid;
        if (window.Sound && typeof Sound.playTileDrop === 'function') Sound.playTileDrop(sel.tileIds.length, false);
      }
    }

    if (!placed) {
      _state.tableGrid = savedTable;
      _rackGrid = savedRack;
      if (window.Sound && typeof Sound.playTileInvalid === 'function') Sound.playTileInvalid();
    } else {
      _tapSelected = null;
    }
    _renderAllBoards();
  }

  function _pulseScoreMeter() {
    const el = document.getElementById('tr-score-meter');
    if (el) {
      el.classList.remove('is-shake');
      void el.offsetWidth;
      el.classList.add('is-shake');
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     7. UI 셸 & 렌더링 (문구·배너 없는 깔끔하고 큼지막한 테이블 + 2열 랙)
     ═══════════════════════════════════════════════════════════════════ */
  function _renderShell() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="g T tilerummy" id="tilerummy-stage">
        <div class="in">
          <header class="hd">
            <h1>타일 러미<span id="tr-deck-meta">남은 타일 0개</span></h1>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>
          <div class="op" id="tr-op-slot"></div>
          <main class="md">
            <div class="tr-table-zone" id="tr-table-zone">
              <div class="tr-table-scroll" id="tr-table-scroll">
                <div class="tr-table-grid" id="tr-table-grid"></div>
              </div>
            </div>
          </main>
          <div class="hn">
            <div class="rk">
              <div class="tr-rk-head" id="tr-rack-bar">
                <div class="tr-rk-tm-wrap">
                  <span class="tr-bar-status" id="tr-score-meter"></span>
                  <div class="tm tr-bar-tm" id="tr-bar-timer" aria-label="남은 시간"><i id="tr-timer-fill" style="width:100%"></i></div>
                </div>
                <div class="tr-bar-right" id="tr-action-row"></div>
              </div>
              <div class="tr-rack-scroll" id="tr-rack-scroll">
                <div class="tr-rack-grid" id="tr-rack-grid"></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    const rootEl = document.getElementById('tilerummy-stage');
    if (window.GachiStage && rootEl) {
      window.GachiStage.bindHeaderActions(rootEl, {
        onRules: () => {
          window.GachiStage.openRulesModal(rootEl, {
            id: 'tilerummy-rules-modal',
            title: '타일 러미 규칙',
            sections: [
              {
                heading: '세트 조합 (3개 이상)',
                lines: [
                  '같은 숫자·다른 색 3~4개(그룹) 또는 같은 색 연속 오름차순 3개 이상(런, 13→1 불가)으로 가로로 나란히 놓습니다.',
                  '빨강은 가로 막대, 파랑은 네모, 주황은 마름모, 검정은 동그라미 표시로 색을 함께 구분합니다.'
                ]
              },
              {
                heading: '처음 등록 (30점 이상)',
                lines: [
                  '처음에는 내 타일만으로 합계 30점 이상을 새 세트로 등록해야 합니다.',
                  '등록한 뒤에는 보드 위 모든 타일을 자유롭게 분할·재배치하고 별(★) 타일을 교체해 다시 쓸 수 있습니다.'
                ]
              },
              {
                heading: '드래그 · 꾹 누르기 · 승리',
                lines: [
                  '타일을 끌어 원하는 칸에 놓거나, 0.3초 꾹 눌러 옆에 붙은 묶음 전체를 한꺼번에 들 수 있습니다.',
                  '내 타일을 모두 내려놓으면 승리하며, 덱 소진 후 전원 패스 시 남은 점수가 가장 적은 사람이 이깁니다.'
                ]
              }
            ]
          });
        }
      });
    }

    const tScrollEl = document.getElementById('tr-table-scroll');
    if (tScrollEl) {
      tScrollEl.addEventListener('pointerdown', _onTableScrollPointerDownCapture, { capture: true });
      tScrollEl.addEventListener('touchstart', (e) => {
        if (e.touches && e.touches.length >= 2) e.preventDefault();
      }, { passive: false });
      tScrollEl.addEventListener('touchmove', (e) => {
        if (e.touches && e.touches.length >= 2) e.preventDefault();
      }, { passive: false });
      tScrollEl.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
      tScrollEl.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
      tScrollEl.addEventListener('wheel', (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.15 : -0.15;
        _setTableZoom(_tableZoom + delta, e.clientX, e.clientY);
      }, { passive: false });
    }

    if (typeof ResizeObserver !== 'undefined') {
      if (_resizeObserver) {
        _resizeObserver.disconnect();
      }
      _resizeObserver = new ResizeObserver(() => {
        if (_pointerState) return;
        _updateDynamicTableScale();
        _updateDynamicRackScale();
      });
      const tScroll = document.getElementById('tr-table-scroll');
      const rScroll = document.getElementById('tr-rack-scroll');
      if (tScroll) _resizeObserver.observe(tScroll);
      if (rScroll) _resizeObserver.observe(rScroll);
    }

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (!_container) return;
        _updateDynamicTableScale();
        _updateDynamicRackScale();
      });
    }
  }

  function _updateSortButtons() {
    const btnSort = document.getElementById('btn-tr-sort');
    if (btnSort) {
      btnSort.textContent = _rackSortMode === 'color' ? '정리 123' : '정리 777';
    }
  }

  function _renderTileInnerHtml(tid, isRack) {
    const m = _state.allTilesMap[tid];
    if (!m) return '';
    const colorCls = m.isJoker ? `is-joker-${m.variant || 'dark'}` : `is-${m.color}`;
    return `
      <div class="tr-tile ${colorCls} ${isRack ? 'is-rack' : 'is-board'}">
        <span class="tr-tile-num">${m.isJoker ? '<i class="fa-solid fa-star"></i>' : m.num}</span>
        <span class="tr-tile-dot"></span>
      </div>
    `;
  }

  function _syncAndRender(forceSortRack = false) {
    if (!_container) return;
    const gameScreen = document.getElementById('screen-game');
    const savedScroll = gameScreen ? gameScreen.scrollTop : 0;

    _ensureTurnDraftBase(forceSortRack);
    if (_state.phase === 'playing' && _isMyTurn()) {
      _remoteHover = null;
    }
    if (_state.eventSeq > _playedEventSeq && _state.lastPlayedTileIds && _state.lastPlayedTileIds.length > 0) {
      _markRecentMoved(_state.lastPlayedTileIds);
    }

    _renderAllBoards();

    const curPlayer = _state.players[_state.currentTurnIdx];
    const isNewEv = _state.eventSeq > _playedEventSeq;
    if (isNewEv) {
      _playSyncedEventSfx(_state.lastEvent);
    }

    // 내 차례 시작 시 산뜻한 턴 알림음 재생 (호스트·게스트 공통)
    if (_state.phase === 'playing' && curPlayer) {
      const turnKey = `${_state.eventSeq}:${curPlayer.id}`;
      if (turnKey !== _lastNotifiedTurnKey) {
        _lastNotifiedTurnKey = turnKey;
        if ((_isDevMode || String(curPlayer.id) === _myId) && window.Sound && typeof Sound.playTurnNotify === 'function') {
          const evType = _state.lastEvent && _state.lastEvent.type;
          const delayMs = (isNewEv && evType && evType !== 'deal') ? 190 : 60;
          clearTimeout(_endTimer);
    clearTimeout(_turnChimeTimer);
    _endResultScheduled = false;
          _turnChimeTimer = setTimeout(() => {
            if (_state.phase === 'playing' && window.Sound && typeof Sound.playTurnNotify === 'function') {
              Sound.playTurnNotify();
            }
          }, delayMs);
        }
      }
    }

    if (_state.phase === 'playing' && curPlayer && String(curPlayer.id) !== _lastReportedTurnId) {
      _lastReportedTurnId = String(curPlayer.id);
      if (typeof window !== 'undefined' && window.App && typeof window.App.updateInGameTurn === 'function') {
        window.App.updateInGameTurn(curPlayer.id);
      }
    }

    if (gameScreen && gameScreen.scrollTop !== savedScroll) {
      gameScreen.scrollTop = savedScroll;
    }

    if (_state.eventSeq > _playedEventSeq) {
      _playedEventSeq = _state.eventSeq;
    }

    _broadcastMaskedState();
  }

  function _ensureTileMeta(tileId) {
    if (!tileId || typeof tileId !== 'string') return;
    if (!_state.allTilesMap) _state.allTilesMap = {};
    if (_state.allTilesMap[tileId]) return;
    if (tileId === 'joker_0') {
      _state.allTilesMap[tileId] = { id: 'joker_0', color: 'joker', num: 0, isJoker: true, copy: 0, variant: 'dark' };
      return;
    }
    if (tileId === 'joker_1') {
      _state.allTilesMap[tileId] = { id: 'joker_1', color: 'joker', num: 0, isJoker: true, copy: 1, variant: 'red' };
      return;
    }
    const parts = tileId.split('_');
    if (parts.length === 3) {
      const num = parseInt(parts[1], 10);
      const copy = parseInt(parts[2], 10);
      if (Number.isFinite(num) && Number.isFinite(copy)) {
        _state.allTilesMap[tileId] = { id: tileId, color: parts[0], num, isJoker: false, copy };
      }
    }
  }

  function _maskStateForPeer(state, viewerPeerId) {
    const cloned = JSON.parse(JSON.stringify(state));
    const isGameOver = cloned.phase === 'gameover';
    const vid = String(viewerPeerId || '');

    // 덱 타일 ID 노출 차단 (남은 장수 length만 유지)
    cloned.deck = new Array(Array.isArray(state.deck) ? state.deck.length : 0).fill('hidden');

    const visibleTileIds = new Set();
    _getGridTileIds(cloned.tableGrid).forEach(tid => visibleTileIds.add(tid));
    _getGridTileIds(cloned.turnStartGrid).forEach(tid => visibleTileIds.add(tid));
    if (Array.isArray(cloned.lastPlayedTileIds)) {
      cloned.lastPlayedTileIds.forEach(tid => visibleTileIds.add(tid));
    }

    if (Array.isArray(cloned.players)) {
      cloned.players = cloned.players.map(p => {
        if (!p || !Array.isArray(p.tiles)) return p;
        const isRecipient = vid && String(p.id) === vid;
        if (isGameOver || isRecipient) {
          p.tiles.forEach(tid => visibleTileIds.add(tid));
        } else {
          p.tiles = p.tiles.map((_, idx) => `hidden_${p.id}_${idx}`);
        }
        return p;
      });
    }

    const maskedMap = {};
    const srcMap = state.allTilesMap || {};
    visibleTileIds.forEach(tid => {
      if (srcMap[tid]) maskedMap[tid] = srcMap[tid];
    });
    cloned.allTilesMap = maskedMap;

    return cloned;
  }

  function _broadcastMaskedState(targetPeerId) {
    if (!_isHost || _isDevMode || typeof P2P === 'undefined' || typeof P2P.send !== 'function') return;
    if (targetPeerId) {
      P2P.send({ type: 'tilerummy_sync', state: _maskStateForPeer(_state, targetPeerId) }, targetPeerId);
      return;
    }
    const peerIds = typeof P2P.getAuthorizedPeers === 'function'
      ? P2P.getAuthorizedPeers()
      : _state.players.filter(p => !p.isHost && !p.isBot && p.id).map(p => p.id);
    peerIds.forEach(peerId => {
      if (!peerId) return;
      P2P.send({ type: 'tilerummy_sync', state: _maskStateForPeer(_state, peerId) }, peerId);
    });
  }

  function _playSyncedEventSfx(ev) {
    if (!ev || !window.Sound) return;
    const isRemote = _isDevMode ? false : (ev.actorId && String(ev.actorId) !== _myId);
    if (ev.type === 'deal') {
      if (typeof Sound.playTileSort === 'function') Sound.playTileSort();
    } else if (ev.type === 'first_meld' || ev.type === 'commit') {
      if (typeof Sound.playTileDrop === 'function') Sound.playTileDrop(ev.count || 1, isRemote);
      if (typeof Sound.playTileCommit === 'function') Sound.playTileCommit(ev.type === 'first_meld');
    } else if (ev.type === 'draw') {
      if (typeof Sound.playTileDraw === 'function') Sound.playTileDraw();
    } else if (ev.type === 'pass' || ev.type === 'timeout') {
      if (typeof Sound.playTileReset === 'function') Sound.playTileReset();
    } else if (ev.type === 'gameover') {
      if (ev.finalActionType && (ev.finalActionType === 'first_meld' || ev.finalActionType === 'commit')) {
        if (typeof Sound.playTileDrop === 'function') Sound.playTileDrop(ev.count || 1, isRemote);
      }
      const iWon = ev.winnerId && String(ev.winnerId) === _myId;
      if (iWon && typeof Sound.playWin === 'function') Sound.playWin();
      else if (!iWon && typeof Sound.playLose === 'function') Sound.playLose();
    }
  }

  function _renderAllBoards() {
    if (typeof document !== 'undefined' && document.body && typeof document.querySelectorAll === 'function') {
      document.querySelectorAll('.tr-drag-ghost').forEach(el => {
        if ((!_pointerState || !_pointerState.dragging || el !== _dragGhostEl) && el.parentNode) {
          el.parentNode.removeChild(el);
        }
      });
    }
    _renderPlayersBar();
    _renderTableGrid();
    _renderRackGrid();
    _renderActionControls();
    _updateTurnHud();
  }

  function _renderPlayersBar() {
    if (!window.GachiStage) return;
    const opSlot = document.getElementById('tr-op-slot');
    const meSlot = document.getElementById('tr-me-slot');
    if (!opSlot) return;

    const curPlayer = _state.players[_state.currentTurnIdx];
    const viewPlayer = _getMyPlayer();
    const realMe = _state.players.find((p) => String(p.id) === _myId);
    const isSpectator = !_isDevMode && (!!(_context && _context.isSpectator) || !realMe);
    const meForSeat = viewPlayer || _state.players[0];
    const myTurn = _isMyTurn();

    const getTileCount = (p, isMe) => {
      let tileCount = p.tiles.length;
      if (isMe && myTurn) {
        tileCount = _getGridTileIds(_rackGrid).length;
      } else if (_state.phase === 'playing' && curPlayer && String(curPlayer.id) === String(p.id)) {
        const startSet = new Set(_getGridTileIds(_state.turnStartGrid));
        const placedNow = _getGridTileIds(_state.tableGrid).filter((id) => !startSet.has(id)).length;
        tileCount = Math.max(0, p.tiles.length - placedNow);
      }
      return tileCount;
    };

    opSlot.dataset.playerCount = String(_state.players.length);
    opSlot.innerHTML = _state.players.map((p) => {
      const isMe = !!(meForSeat && String(p.id) === String(meForSeat.id));
      const isTurn = _state.phase === 'playing' && curPlayer && String(curPlayer.id) === String(p.id);
      const isWin = _state.phase === 'gameover' && _state.winnerId && String(_state.winnerId) === String(p.id);
      const tileCount = getTileCount(p, isMe);
      let subText = '';
      if (p.eliminated) subText = '나갔어요';
      else if (isWin) subText = '이겼어요';
      else if (isTurn) subText = isMe ? '내 차례' : '고르는 중';
      else if (isMe && !isSpectator && !_isDevMode) subText = '나';

      return window.GachiStage.renderPlayerStrip({
        player: p,
        subText,
        bigHtml: `${tileCount}<small>개</small>`,
        isTurn,
        isOut: !!p.eliminated,
        extraClass: isMe ? 'is-me' : ''
      });
    }).join('');
  }

  const _BOARD_SCALE_VARS = [
    '--tr-col-w', '--tr-row-h', '--tr-board-tile-w', '--tr-board-tile-h',
    '--tr-board-tile-fs', '--tr-board-tile-radius', '--tr-board-tile-border',
    '--tr-grid-col-gap', '--tr-grid-row-gap', '--tr-tile-dot-size', '--tr-tile-depth',
    '--tr-tile-pad-b'
  ];
  const _RACK_SCALE_VARS = [
    '--tr-rack-col-w', '--tr-rack-tile-max-w', '--tr-rack-row-h',
    '--tr-rack-fs', '--tr-rack-col-gap', '--tr-rack-tile-radius',
    '--tr-rack-tile-border', '--tr-tile-dot-size'
  ];

  function _clearStyleVars(el, keys) {
    if (!el || !el.style) return;
    keys.forEach(k => {
      if (typeof el.style.removeProperty === 'function') {
        el.style.removeProperty(k);
      } else if (typeof el.style.setProperty === 'function') {
        el.style.setProperty(k, '');
      }
    });
  }

  /**
   * 2D 그리드(7x16) 공간이 부족하면 셀과 카드 크기를 비율에 맞춰 자동 축소
   */
  function _updateDynamicTableScale() {
    if (_pointerState && _pointerState.dragging) return;
    const gridEl = document.getElementById('tr-table-grid');
    const scrollBox = document.getElementById('tr-table-scroll');
    if (!gridEl || !scrollBox) return;

    const boxW = scrollBox.clientWidth || (typeof scrollBox.getBoundingClientRect === 'function' ? scrollBox.getBoundingClientRect().width : 0);
    const boxH = scrollBox.clientHeight || (typeof scrollBox.getBoundingClientRect === 'function' ? scrollBox.getBoundingClientRect().height : 0);
    if (!boxW || !boxH) return;

    const winW = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1200;
    let baseW = 48, baseH = 62, baseFs = 1.24, colGap = 2, rowGap = 2, minW = 24, minH = 33;
    if (winW <= 375) {
      baseW = 34; baseH = 46; baseFs = 1.0; colGap = 2; rowGap = 3; minW = 30; minH = 41;
    } else if (winW <= 760) {
      baseW = 38; baseH = 51; baseFs = 1.06; colGap = 2; rowGap = 3; minW = 32; minH = 44;
    }

    const availW = Math.max(120, boxW - 6);
    const availH = Math.max(80, boxH - 8);
    const fitW = Math.floor((availW - (GRID_COLS - 1) * colGap) / GRID_COLS);
    const fitH = Math.floor((availH - (GRID_ROWS - 1) * rowGap) / GRID_ROWS);
    const z = Math.max(MIN_TABLE_ZOOM, Math.min(MAX_TABLE_ZOOM, _tableZoom));

    if (fitW >= baseW && fitH >= baseH && Math.abs(z - DEFAULT_TABLE_ZOOM) <= 0.01) {
      _clearStyleVars(gridEl, _BOARD_SCALE_VARS);
      return;
    }

    const baseCellW = (fitW >= baseW && fitH >= baseH) ? baseW : Math.max(minW, Math.min(baseW, fitW));
    const baseCellH = (fitW >= baseW && fitH >= baseH) ? baseH : Math.max(minH, Math.min(baseH, fitH, Math.round(baseCellW * 1.42)));
    const baseTileW = Math.min(baseCellW, Math.max(minW, Math.round(baseCellH * 0.8)));
    const baseTileH = Math.min(baseCellH, Math.max(minH, Math.round(baseTileW * 1.38)));
    const fitScale = Math.min(baseTileW / baseW, baseTileH / baseH);

    // 0.55× 축소(전체 조망) ~ 2.2× 확대 지원
    const cellW = Math.max(16, Math.round(baseCellW * z));
    const cellH = Math.max(22, Math.round(baseCellH * z));
    const tileW = Math.max(15, Math.round(baseTileW * z));
    const tileH = Math.max(21, Math.round(baseTileH * z));
    const fs = Math.max(0.56, +(baseFs * fitScale * (1 + (z - 1) * 0.78)).toFixed(2));
    const effColGap = Math.max(cellW < 24 ? 1 : colGap, Math.round(colGap * z));
    const effRowGap = Math.max(cellH < 32 ? 1 : rowGap, Math.round(rowGap * z));

    gridEl.style.setProperty('--tr-col-w', `${cellW}px`);
    gridEl.style.setProperty('--tr-row-h', `${cellH}px`);
    gridEl.style.setProperty('--tr-board-tile-w', `${tileW}px`);
    gridEl.style.setProperty('--tr-board-tile-h', `${tileH}px`);
    gridEl.style.setProperty('--tr-board-tile-fs', `${fs}rem`);
    gridEl.style.setProperty('--tr-board-tile-radius', `${tileW < 25 ? 5 : (tileW > 48 ? 9 : 6)}px`);
    gridEl.style.setProperty('--tr-board-tile-border', tileW < 25 ? '1.5px' : '2px');
    gridEl.style.setProperty('--tr-grid-col-gap', `${effColGap}px`);
    gridEl.style.setProperty('--tr-grid-row-gap', `${effRowGap}px`);
    gridEl.style.setProperty('--tr-tile-dot-size', `${Math.max(3, Math.round(tileW * 0.16))}px`);
    gridEl.style.setProperty('--tr-tile-depth', tileW < 25 ? '2px' : '3px');
    gridEl.style.setProperty('--tr-tile-pad-b', `${Math.max(4, Math.round(tileH * 0.17))}px`);
  }

  /**
   * 랙 열 수가 늘어나거나 가로/세로 공간이 부족하면 개인 랙 카드도 비율에 맞춰 자동 축소
   */
  function _updateDynamicRackScale() {
    const rackEl = document.getElementById('tr-rack-grid');
    const scrollBox = document.getElementById('tr-rack-scroll');
    if (!rackEl || !scrollBox) return;

    const boxW = scrollBox.clientWidth || (typeof scrollBox.getBoundingClientRect === 'function' ? scrollBox.getBoundingClientRect().width : 0);
    const boxH = scrollBox.clientHeight || (typeof scrollBox.getBoundingClientRect === 'function' ? scrollBox.getBoundingClientRect().height : 0);
    if (!boxW || !boxH) return;

    const winW = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1200;
    let baseW = 48, maxW = 54, baseH = 68, baseFs = 1.38, colGap = 4, minW = 24;
    if (winW <= 375) {
      baseW = 32; maxW = 38; baseH = 48; baseFs = 1.02; colGap = 3; minW = 21;
    } else if (winW <= 640) {
      baseW = 36; maxW = 44; baseH = 52; baseFs = 1.08; colGap = 3; minW = 22;
    }

    const availW = Math.max(120, boxW - 10);
    const maxRowH = Math.max(30, Math.floor((boxH - 18) / RACK_ROWS));
    const fitColW = Math.floor((availW - Math.max(0, _rackCols - 1) * colGap) / _rackCols);

    if (fitColW >= baseW && maxRowH >= baseH) {
      _clearStyleVars(rackEl, _RACK_SCALE_VARS);
      return;
    }

    const colW = Math.max(minW, Math.min(baseW, fitColW, Math.floor(maxRowH / 1.32)));
    const rowH = Math.max(30, Math.min(baseH, maxRowH, Math.round(colW * 1.38)));
    const scale = Math.min(colW / baseW, rowH / baseH);
    const fs = Math.max(0.7, +(baseFs * scale).toFixed(2));
    const tightGap = colW < 27 ? 2 : colGap;

    rackEl.style.setProperty('--tr-rack-col-w', `${colW}px`);
    rackEl.style.setProperty('--tr-rack-tile-max-w', `${Math.max(colW, Math.min(maxW, fitColW))}px`);
    rackEl.style.setProperty('--tr-rack-row-h', `${rowH}px`);
    rackEl.style.setProperty('--tr-rack-fs', `${fs}rem`);
    rackEl.style.setProperty('--tr-rack-col-gap', `${tightGap}px`);
    rackEl.style.setProperty('--tr-rack-tile-radius', `${colW < 28 ? 5 : 7}px`);
    rackEl.style.setProperty('--tr-rack-tile-border', colW < 26 ? '1.5px' : '2px');
    rackEl.style.setProperty('--tr-tile-dot-size', colW < 28 ? '3.5px' : '4.5px');
  }

  function _renderTableGrid() {
    const gridEl = document.getElementById('tr-table-grid');
    if (!gridEl) return;

    const myTurn = _isMyTurn();
    const me = _getMyPlayer();

    // 각 타일이 속한 가로 세트의 유효성(초록/빨강 밑줄) 사전 계산
    const melds = _extractMeldsFromGrid(_state.tableGrid);
    const cellValidity = {}; // "r,c" -> { valid, isStart, isEnd }
    melds.forEach(m => {
      const res = _validateMeld(m.tiles, _state.allTilesMap, true);
      m.cells.forEach((cell, idx) => {
        cellValidity[_cellKey(cell.r, cell.c)] = {
          valid: res.valid,
          isStart: idx === 0,
          isEnd: idx === m.cells.length - 1
        };
      });
    });

    // 원격 플레이어의 실시간 드래그 호버 타일 맵
    const remoteGhostMap = {};
    if (_remoteHover && _remoteHover.tiles && String(_remoteHover.actorId) !== _myId) {
      _remoteHover.tiles.forEach((tid, idx) => {
        const cc = _remoteHover.c + idx;
        if (_remoteHover.r >= 0 && _remoteHover.r < GRID_ROWS && cc >= 0 && cc < GRID_COLS) {
          remoteGhostMap[_cellKey(_remoteHover.r, cc)] = tid;
        }
      });
    }

    gridEl.style.setProperty('--tr-cols', String(GRID_COLS));
    gridEl.style.setProperty('--tr-rows', String(GRID_ROWS));

    let html = '';
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const key = _cellKey(r, c);
        const tid = _state.tableGrid[key];
        const ghostTid = remoteGhostMap[key];

        if (tid) {
          const m = _state.allTilesMap[tid];
          const colorCls = m.isJoker ? `is-joker-${m.variant || 'dark'}` : `is-${m.color}`;
          const v = cellValidity[key];
          const validCls = v ? (v.valid ? 'is-set-valid' : 'is-set-invalid') : '';
          const edgeCls = v ? `${v.isStart ? 'is-seg-start' : ''} ${v.isEnd ? 'is-seg-end' : ''}` : '';
          const locked = myTurn && me && !me.hasMelded && _turnStartGridIds.has(tid);
          const fromMyHand = myTurn && _turnStartHandSet.has(tid);
          const isSel = _tapSelected && _tapSelected.source === 'table' && _tapSelected.tileIds.includes(tid);
          const isFresh = _recentMovedIds.has(tid);

          const tileAria = m.isJoker ? '조커 타일' : `${m.num} 타일`;
          html += `
            <div class="tr-grid-cell has-tile ${validCls} ${edgeCls}" data-rc="${key}">
              <button type="button"
                class="tr-tile is-board ${colorCls} ${locked ? 'is-locked' : ''} ${fromMyHand ? 'is-my-draft' : ''} ${isSel ? 'is-selected' : ''} ${isFresh ? 'is-fresh-drop' : ''}"
                data-src="table" data-r="${r}" data-c="${c}" data-tid="${_escapeHtml(tid)}"
                aria-label="${tileAria}"
                ${(!myTurn || locked) ? 'data-non-drag="1"' : ''}>
                <span class="tr-tile-num">${m.isJoker ? '<i class="fa-solid fa-star" aria-hidden="true"></i>' : m.num}</span>
                <span class="tr-tile-dot"></span>
              </button>
            </div>
          `;
        } else if (ghostTid && _state.allTilesMap[ghostTid]) {
          const gm = _state.allTilesMap[ghostTid];
          const gColorCls = gm.isJoker ? `is-joker-${gm.variant || 'dark'}` : `is-${gm.color}`;
          html += `
            <div class="tr-grid-cell is-remote-hover" data-rc="${key}">
              <div class="tr-tile is-board is-remote-ghost ${gColorCls}">
                <span class="tr-tile-num">${gm.isJoker ? '<i class="fa-solid fa-star"></i>' : gm.num}</span>
                <span class="tr-tile-dot"></span>
              </div>
            </div>
          `;
        } else {
          html += `<div class="tr-grid-cell is-empty" data-rc="${key}" data-zone="table" data-r="${r}" data-c="${c}"></div>`;
        }
      }
    }

    gridEl.innerHTML = html;
    _updateDynamicTableScale();

    // 이벤트 바인딩
    gridEl.querySelectorAll('.tr-tile[data-src="table"]').forEach(btn => {
      btn.addEventListener('pointerdown', (e) => {
        _onTilePointerDown(e, 'table', Number(btn.dataset.r), Number(btn.dataset.c), btn.dataset.tid);
      });
    });
    gridEl.querySelectorAll('.tr-grid-cell.is-empty').forEach(cell => {
      cell.addEventListener('click', () => {
        _onEmptyCellClick('table', Number(cell.dataset.r), Number(cell.dataset.c));
      });
    });
  }

  function _renderRackGrid() {
    if (_isDevMode) {
      const ownerEl = document.getElementById('tr-dev-owner');
      const viewPlayer = _getMyPlayer();
      if (ownerEl && viewPlayer) {
        ownerEl.textContent = (String(viewPlayer.id) === _myId) ? '내 랙' : `${viewPlayer.name}`;
      }
    }
    const rackEl = document.getElementById('tr-rack-grid');
    if (!rackEl) return;

    rackEl.style.setProperty('--tr-rack-cols', String(_rackCols));

    let html = '';
    for (let r = 0; r < RACK_ROWS; r++) {
      for (let c = 0; c < _rackCols; c++) {
        const key = _cellKey(r, c);
        const tid = _rackGrid[key];
        if (tid && _state.allTilesMap[tid]) {
          const m = _state.allTilesMap[tid];
          const colorCls = m.isJoker ? `is-joker-${m.variant || 'dark'}` : `is-${m.color}`;
          const isSel = _tapSelected && _tapSelected.source === 'rack' && _tapSelected.tileIds.includes(tid);

          const tileAria = m.isJoker ? '조커 타일' : `${m.num} 타일`;
          html += `
            <div class="tr-rack-cell has-tile" data-rc="${key}">
              <button type="button"
                class="tr-tile is-rack ${colorCls} ${isSel ? 'is-selected' : ''}"
                data-src="rack" data-r="${r}" data-c="${c}" data-tid="${_escapeHtml(tid)}"
                aria-label="${tileAria}">
                <span class="tr-tile-num">${m.isJoker ? '<i class="fa-solid fa-star" aria-hidden="true"></i>' : m.num}</span>
                <span class="tr-tile-dot"></span>
              </button>
            </div>
          `;
        } else {
          html += `<div class="tr-rack-cell is-empty" data-rc="${key}" data-zone="rack" data-r="${r}" data-c="${c}"></div>`;
        }
      }
    }

    rackEl.innerHTML = html;
    _updateDynamicRackScale();

    rackEl.querySelectorAll('.tr-tile[data-src="rack"]').forEach(btn => {
      btn.addEventListener('pointerdown', (e) => {
        _onTilePointerDown(e, 'rack', Number(btn.dataset.r), Number(btn.dataset.c), btn.dataset.tid);
      });
    });
    rackEl.querySelectorAll('.tr-rack-cell.is-empty').forEach(cell => {
      cell.addEventListener('click', () => {
        _onEmptyCellClick('rack', Number(cell.dataset.r), Number(cell.dataset.c));
      });
    });
  }

  function _calcLiveInitialPoints() {
    const melds = _extractMeldsFromGrid(_state.tableGrid);
    let total = 0;
    for (const m of melds) {
      if (m.tiles.every(tid => _turnStartHandSet.has(tid))) {
        const res = _validateMeld(m.tiles, _state.allTilesMap, true);
        if (res.valid) total += res.points;
      }
    }
    return total;
  }

  function _renderActionControls() {
    const row = document.getElementById('tr-action-row');
    const statusEl = document.getElementById('tr-score-meter');
    if (!row) return;
    const myTurn = _isMyTurn();
    const me = _getMyPlayer();
    const curPlayer = _state.players[_state.currentTurnIdx];

    const commitCheck = myTurn
      ? _validateTurnCommit(
          _state.turnStartGrid,
          [..._turnStartHandSet],
          _state.tableGrid,
          me ? me.hasMelded : false,
          _state.allTilesMap
        )
      : { ok: false };

    const hasUndo = myTurn && _undoStack.length > 0;
    const pts = (myTurn && me && !me.hasMelded) ? _calcLiveInitialPoints() : 0;

    if (statusEl) {
      statusEl.classList.remove('is-ok', 'is-warn');
      if (_state.phase === 'gameover') {
        const w = _state.players.find((p) => String(p.id) === String(_state.winnerId));
        statusEl.textContent = w ? `${w.name} 승리!` : '경기 종료';
        statusEl.classList.add('is-ok');
      } else if (!myTurn) {
        statusEl.textContent = curPlayer ? `${curPlayer.name} 차례` : '';
      } else if (commitCheck.ok) {
        statusEl.textContent = '제출 가능';
        statusEl.classList.add('is-ok');
      } else if (hasUndo && !commitCheck.ok && me && me.hasMelded) {
        statusEl.textContent = '세트 확인 필요';
        statusEl.classList.add('is-warn');
      } else {
        statusEl.textContent = '';
      }
    }

    const parts = [];
    if (_state.phase !== 'gameover') {
      parts.push(`<button type="button" class="tr-ctrl-btn${_rackSortMode === 'color' ? ' is-active' : ''}" id="btn-tr-sort-123" aria-label="색상순 정렬 123" aria-pressed="${_rackSortMode === 'color' ? 'true' : 'false'}">123</button>`);
      parts.push(`<button type="button" class="tr-ctrl-btn${_rackSortMode === 'num' ? ' is-active' : ''}" id="btn-tr-sort-777" aria-label="숫자순 정렬 777" aria-pressed="${_rackSortMode === 'num' ? 'true' : 'false'}">777</button>`);
      parts.push(`<button type="button" class="tr-ctrl-btn tr-ctrl-icon" id="btn-tr-undo" aria-label="되돌리기" title="되돌리기"${hasUndo ? '' : ' disabled'}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg></button>`);
      if (myTurn) {
        parts.push(`<button type="button" class="tr-ctrl-btn tr-ctrl-icon" id="btn-tr-draw-pass" aria-label="${_state.deck.length > 0 ? '타일 뽑기' : '패스'}" title="${_state.deck.length > 0 ? '타일 뽑기' : '패스'}"${_pendingActionLock ? ' disabled' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>`);
        parts.push(`<button type="button" class="tr-ctrl-btn tr-ctrl-submit" id="btn-tr-commit"${(commitCheck.ok && !_pendingActionLock) ? '' : ' disabled'}>제출</button>`);
      } else {
        parts.push('<button type="button" class="tr-ctrl-btn tr-ctrl-icon" disabled aria-label="타일 뽑기"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>');
        parts.push('<button type="button" class="tr-ctrl-btn tr-ctrl-submit" disabled>제출</button>');
      }
    }
    row.innerHTML = parts.join('');

    const bind = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', fn);
    };

    bind('btn-tr-sort-123', () => {
      _rackSortMode = 'color';
      _arrangeRackSorted(_getGridTileIds(_rackGrid), 'color');
      _tapSelected = null;
      if (window.Sound && typeof Sound.playTileSort === 'function') Sound.playTileSort();
      _renderAllBoards();
    });
    bind('btn-tr-sort-777', () => {
      _rackSortMode = 'num';
      _arrangeRackSorted(_getGridTileIds(_rackGrid), 'num');
      _tapSelected = null;
      if (window.Sound && typeof Sound.playTileSort === 'function') Sound.playTileSort();
      _renderAllBoards();
    });

    if (!myTurn) return;

    bind('btn-tr-undo', _undoLastMove);
    bind('btn-tr-draw-pass', () => {
      if (_pendingActionLock) return;
      _cleanupPointerDrag();
      _tapSelected = null;
      _dispatchAction({ action: 'draw_pass' });
    });
    bind('btn-tr-commit', () => {
      if (_pendingActionLock) return;
      const recheck = _validateTurnCommit(
        _state.turnStartGrid,
        [..._turnStartHandSet],
        _state.tableGrid,
        me ? me.hasMelded : false,
        _state.allTilesMap
      );
      if (!recheck.ok) {
        if (window.Sound && typeof Sound.playTileInvalid === 'function') Sound.playTileInvalid();
        _pulseScoreMeter();
        return;
      }
      _dispatchAction({ action: 'commit_turn', tableGrid: recheck.cleanGrid });
    });
  }

  function _updateTurnHud(remMsOverride) {
    const deckMeta = document.getElementById('tr-deck-meta');
    const timerFill = document.getElementById('tr-timer-fill');

    if (deckMeta) {
      deckMeta.textContent = `남은 타일 ${_state.deck.length}개`;
    }

    if (!timerFill) return;
    if (_state.phase === 'gameover') {
      timerFill.style.width = '0%';
      timerFill.classList.remove('is-urgent');
      return;
    }

    const totalMs = TURN_SECONDS * 1000;
    const remMs = (typeof remMsOverride === 'number')
      ? remMsOverride
      : (_turnDeadlineMs > 0 ? Math.max(0, _turnDeadlineMs - Date.now()) : _turnTimeLeft * 1000);
    const pct = Math.max(0, Math.min(100, (remMs / totalMs) * 100));
    const secVal = Math.max(0, Math.ceil(remMs / 1000));
    timerFill.style.width = `${pct.toFixed(1)}%`;
    timerFill.classList.toggle('is-urgent', secVal <= 5);
  }

  function _dispatchAction(payload) {
    if (_isHost) {
      const actorId = _isDevMode
        ? (_state.players[_state.currentTurnIdx]?.id || _myId)
        : _myId;
      _handleAction(payload, actorId);
    } else if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      _pendingActionLock = true;
      _renderActionControls();
      P2P.send({
        type: 'tilerummy_action',
        playerId: _myId,
        payload
      });
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     8. P2P 메시지 & 실시간 라이브 릴레이 & 중도 이탈 처리
     ═══════════════════════════════════════════════════════════════════ */
  function _onP2PMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;

    if (data.type === 'tilerummy_action') {
      if (_isHost && data.payload) {
        const verifiedActor = (senderId && senderId !== 'host') ? senderId : data.playerId;
        _handleAction(data.payload, verifiedActor);
      }
      return;
    }

    // 실시간 라이브 테이블 동기화 (모든 참가자가 즉시 이동 과정을 봄!)
    if (data.type === 'tilerummy_live') {
      const curPlayer = _state.players[_state.currentTurnIdx];
      const actor = (_isHost && senderId && senderId !== 'host') ? String(senderId) : String(data.actorId || senderId || '');
      if (!curPlayer || String(curPlayer.id) !== actor) return;

      if (actor !== _myId && data.tableGrid) {
        _state.tableGrid = _cloneGrid(data.tableGrid);
        _getGridTileIds(_state.tableGrid).forEach(tid => _ensureTileMeta(tid));
        if (data.movedTileIds && data.movedTileIds.length > 0) {
          data.movedTileIds.forEach(tid => _ensureTileMeta(tid));
          _markRecentMoved(data.movedTileIds);
        }
        if (window.Sound) {
          if (data.sfx === 'group_pickup' && typeof Sound.playTileGroupPickup === 'function') Sound.playTileGroupPickup(true);
          else if (data.sfx === 'pickup' && typeof Sound.playTilePickup === 'function') Sound.playTilePickup(true);
          else if (data.sfx === 'reset' && typeof Sound.playTileReset === 'function') Sound.playTileReset();
          else if (typeof Sound.playTileDrop === 'function') Sound.playTileDrop((data.movedTileIds || []).length || 1, true);
        }
        _renderTableGrid();
        _renderPlayersBar();
      }
      // 호스트는 게스트의 실시간 움직임을 다른 모든 참가자에게 중계
      if (_isHost && actor !== _myId && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
        P2P.send({
          type: 'tilerummy_live',
          actorId: actor,
          tableGrid: _cloneGrid(_state.tableGrid),
          movedTileIds: data.movedTileIds || [],
          sfx: data.sfx || 'drop'
        });
      }
      return;
    }

    // 실시간 원격 타일 드래그 호버 미리보기
    if (data.type === 'tilerummy_hover') {
      const curPlayer = _state.players[_state.currentTurnIdx];
      const actor = (_isHost && senderId && senderId !== 'host') ? String(senderId) : String(data.actorId || senderId || '');
      if (!curPlayer || String(curPlayer.id) !== actor) return;

      if (actor !== _myId) {
        const hadHover = !!_remoteHover;
        const nextHover = (data.tiles && data.tiles.length > 0)
          ? { actorId: actor, tiles: [...data.tiles], r: data.r, c: data.c }
          : null;
        if (nextHover) nextHover.tiles.forEach(tid => _ensureTileMeta(tid));
        if (nextHover && hadHover && (_remoteHover.r !== nextHover.r || _remoteHover.c !== nextHover.c)) {
          const now = Date.now();
          if (now - _lastHoverSoundTs >= 75 && window.Sound && typeof Sound.playTileSlide === 'function') {
            _lastHoverSoundTs = now;
            Sound.playTileSlide(true);
          }
        }
        _remoteHover = nextHover;
        _renderTableGrid();
      }
      if (_isHost && actor !== _myId && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
        P2P.send({
          type: 'tilerummy_hover',
          actorId: actor,
          tiles: data.tiles || null,
          r: data.r,
          c: data.c
        });
      }
      return;
    }

    if (data.type === 'tilerummy_sync') {
      if (!_isHost && data.state) {
        _state = data.state;
        _pendingActionLock = false;
        _remoteHover = null;
        _syncAndRender(false);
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
    _state.players[idx].eliminated = true;

    if (_isHost) {
      const alive = _state.players.filter(p => !p.eliminated);
      if (alive.length <= 1) {
        _finishGame(alive[0], 'gameover', 0, 700);
        return;
      }
      if (idx === _state.currentTurnIdx) {
        clearInterval(_turnTimer);
        clearTimeout(_botTimer);
        _state.tableGrid = _cloneGrid(_state.turnStartGrid);
        _remoteHover = null;
        _advanceTurn();
      } else {
        _syncAndRender(false);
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
    removePlayer,
    _debug: {
      getState: () => _state,
      setDemoState: (patch) => {
        clearInterval(_turnTimer);
        clearTimeout(_botTimer);
        if (patch && patch.tableGrid) {
          _state.tableGrid = _cloneGrid(patch.tableGrid);
          _state.turnStartGrid = _cloneGrid(patch.turnStartGrid || patch.tableGrid);
          _turnStartGridIds = new Set(_getGridTileIds(_state.turnStartGrid));
        }
        if (patch) {
          const rest = { ...patch };
          delete rest.tableGrid;
          delete rest.turnStartGrid;
          delete rest.turnStartHand;
          delete rest.draftMoves;
          Object.assign(_state, rest);
        }
        const me = _getMyPlayer();
        if (me) {
          _turnStartHandSet = new Set(Array.isArray(patch && patch.turnStartHand) ? patch.turnStartHand : me.tiles);
          _arrangeRackSorted(me.tiles, _rackSortMode);
        }
        if (patch && patch.draftMoves) {
          _undoStack = [{ tableGrid: _cloneGrid(_state.turnStartGrid), rackGrid: _cloneGrid(_rackGrid) }];
        } else {
          _undoStack = [];
        }
        _turnTimeLeft = 34;
        _turnDeadlineMs = Date.now() + 34000;
        _renderAllBoards();
      }
    }
  };
})();
if (typeof window !== 'undefined') window.TileRummyGame = TileRummyGame;
