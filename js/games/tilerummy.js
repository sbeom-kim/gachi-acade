/**
 * tilerummy.js - 가치아케이드 타일 러미 (Tile Rummy)
 * 공식 웹게임 스타일 자유 펠트 테이블 + 실시간 P2P 라이브 중계 + 2열 타일 랙
 * - 4색(빨강/파랑/주황/검정) 1~13 각 2세트(104장) + 와일드(★) 2장 = 총 106장
 * - 격자 없는 자유 펠트 테이블: 아무 곳이나 놓으면 자동 정렬·옆 덱 자동 밀림·유효 나머지 자동 합치기
 * - 0.32초 꾹 누르기: 누른 타일부터 오른쪽 묶음 전체 들기 (PC 마우스·모바일 터치 완벽 대응)
 */
const TileRummyGame = (() => {
  'use strict';

  const BOT_NICKNAMES = [
    '민준', '서연', '지훈', '하은', '도윤',
    '수빈', '현우', '예진', '주원', '유진'
  ];

  const COLORS = ['red', 'blue', 'amber', 'black'];
  const COLOR_ORDER = { red: 0, blue: 1, amber: 2, black: 3, joker: 4 };

  const RACK_ROWS = 2;
  const MIN_RACK_COLS = 14;
  const TOUCH_DRAG_THRESHOLD_PX = 10;
  const INITIAL_HAND_SIZE = 14;
  const INITIAL_MELD_MIN_POINTS = 30;
  const TURN_SECONDS = 60;
  const LONG_PRESS_MS = 320;
  const DRAG_THRESHOLD_PX = 7;

  let _container = null;
  let _onResult = null;
  let _context = null;
  let _myId = 'host';
  let _isHost = false;

  let _state = {
    players: [],          // { id, name, isBot, avatarIcon, avatarColor, tiles: [tileId], hasMelded: false, eliminated: false }
    deck: [],             // 남은 타일 ID 배열
    tableMelds: [],       // [{ id: 'm1', tiles: [tileId, ...] }] (자유 펠트 위 실시간 세트 목록)
    turnStartMelds: [],   // [{ id, tiles }] (이번 턴 시작 스냅샷 — 호스트 권위 검증/원복 기준)
    allTilesMap: {},      // tileId -> { id, color, num, isJoker, copy, variant? }
    currentTurnIdx: 0,
    phase: 'playing',     // 'playing' | 'gameover'
    winnerId: null,
    consecutivePasses: 0,
    lastPlayedTileIds: [],
    eventSeq: 0,
    lastEvent: null,
    roundCount: 1,
    finalScores: null
  };

  // 개인 2열 랙 자유 배치 상태 (상대 턴에도 내 정리 위치 유지!)
  let _rackCols = MIN_RACK_COLS;
  let _rackGrid = {};           // "r,c" -> tileId (r: 0..1)
  let _rackSortMode = 'color';  // 'color'(123) | 'num'(777)

  // 현재 내 턴 드래프트 & 실행취소 스택
  let _turnStartHandSet = new Set();
  let _turnStartTableIds = new Set();
  let _turnStartLockedMeldSigs = new Set(); // 최초 등록 전 수정 불가 판별용
  let _draftBaseSeq = -1;
  let _undoStack = [];          // [{ tableMelds, rackGrid }]
  let _meldSeqCounter = 1;

  // 실시간 원격 플레이어 호버 미리보기 및 최근 이동 강조
  let _remoteHover = null;      // { actorId, tiles, targetType, meldId, index }
  let _localHoverPreview = null;// { targetType: 'meld'|'between'|'end', meldId, index }
  let _recentMovedIds = new Set();
  let _recentMovedTimer = null;
  let _lastHoverSendTs = 0;
  let _lastHoverKey = '';
  let _lastHoverSoundTs = 0;

  // 통합 포인터 드래그 + 320ms 꾹 누르기 + 원탭 선택
  let _pointerState = null;
  let _dragGhostEl = null;
  let _tapSelected = null;      // { source: 'rack'|'table', tileIds: [id], meldId?, rackCells? }
  let _autoScrollRaf = null;
  let _resizeTimer = null;
  let _lastMinRackCols = MIN_RACK_COLS;

  function _getMinRackCols() {
    const winW = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1200;
    if (winW <= 480) return 9;
    if (winW <= 640) return 11;
    return MIN_RACK_COLS;
  }

  function _toggleHostMobileLayoutClass(active) {
    if (typeof document === 'undefined') return;
    const layout = document.querySelector('.game-main-layout');
    if (layout) layout.classList.toggle('tilerummy-layout-mode', !!active);
  }

  let _turnTimer = null;
  let _botTimer = null;
  let _endTimer = null;
  let _turnChimeTimer = null;
  let _turnTimeLeft = TURN_SECONDS;
  let _pendingActionLock = false;
  let _playedEventSeq = 0;
  let _lastReportedTurnId = null;
  let _lastNotifiedTurnKey = '';

  /* ═══════════════════════════════════════════════════════════════════
     1. 덱 생성 & 정통 세트(Group / Run) 검증 엔진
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

  function _cloneMelds(melds) {
    return (melds || [])
      .filter(m => m && Array.isArray(m.tiles) && m.tiles.length > 0)
      .map(m => ({ id: m.id, tiles: [...m.tiles] }));
  }

  function _getMeldsTileIds(melds) {
    const ids = [];
    (melds || []).forEach(m => {
      if (m && Array.isArray(m.tiles)) m.tiles.forEach(tid => ids.push(tid));
    });
    return ids;
  }

  function _getGridTileIds(grid) {
    const ids = [];
    if (!grid) return ids;
    Object.keys(grid).forEach(k => {
      if (grid[k]) ids.push(grid[k]);
    });
    return ids;
  }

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
   * 턴 확정(Commit) 전체 정통 규칙 검증 (호스트 권위 검증)
   */
  function _validateTurnCommit(turnStartMelds, origHand, nextMeldsRaw, hasMelded, map) {
    const startIds = new Set(_getMeldsTileIds(turnStartMelds));
    const handSet = new Set(origHand || []);

    const cleanMelds = [];
    const nextIds = new Set();

    for (let i = 0; i < (nextMeldsRaw || []).length; i++) {
      const m = nextMeldsRaw[i];
      if (!m || !Array.isArray(m.tiles) || m.tiles.length === 0) continue;
      const tiles = [];
      for (const tid of m.tiles) {
        if (!map[tid]) return { ok: false, reason: '알 수 없는 타일이 있습니다.' };
        if (nextIds.has(tid)) return { ok: false, reason: '중복된 타일이 있습니다.' };
        if (!startIds.has(tid) && !handSet.has(tid)) return { ok: false, reason: '보유하지 않은 타일입니다.' };
        nextIds.add(tid);
        tiles.push(tid);
      }
      cleanMelds.push({ id: m.id || `m_${Date.now()}_${i}`, tiles });
    }

    // 1. 기존 테이블 타일 유실 금지
    for (const tid of startIds) {
      if (!nextIds.has(tid)) {
        return { ok: false, reason: '기존 테이블 타일을 랙으로 가져갈 수 없습니다.' };
      }
    }

    // 2. 최소 1장 이상 손패에서 내려놓아야 함
    const playedIds = [];
    for (const tid of nextIds) {
      if (handSet.has(tid)) playedIds.push(tid);
    }
    if (playedIds.length === 0) {
      return { ok: false, reason: '내 타일을 1장 이상 내려놓아야 합니다.' };
    }

    // 3. 모든 세트 유효성 검사
    const normalizedMelds = [];
    let pureNewPoints = 0;

    for (const m of cleanMelds) {
      const res = _validateMeld(m.tiles, map, true);
      if (!res.valid) {
        return { ok: false, reason: '규칙에 맞지 않는 세트가 있습니다.' };
      }
      normalizedMelds.push({
        id: m.id,
        tiles: res.orderedTiles,
        _points: res.points
      });
    }

    // 4. 최초 30점 등록 규칙 검증
    if (!hasMelded) {
      const origSigs = _cloneMelds(turnStartMelds)
        .map(m => m.tiles.join(','))
        .sort();
      const untouchedSigs = [];

      for (const nm of normalizedMelds) {
        const hasHand = nm.tiles.some(tid => handSet.has(tid));
        const hasStart = nm.tiles.some(tid => startIds.has(tid));
        if (hasHand && hasStart) {
          return { ok: false, reason: '최초 30점 등록 전에는 기존 세트에 붙일 수 없습니다.' };
        }
        if (hasStart) {
          untouchedSigs.push(nm.tiles.join(','));
        } else {
          pureNewPoints += nm._points;
        }
      }

      untouchedSigs.sort();
      if (untouchedSigs.length !== origSigs.length ||
          untouchedSigs.some((s, i) => s !== origSigs[i])) {
        return { ok: false, reason: '최초 등록 전에는 기존 세트를 수정할 수 없습니다.' };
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
      normalizedMelds: normalizedMelds.map(m => ({ id: m.id, tiles: m.tiles })),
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
   * 랙 좌→우 묶음 추출 (꾹 누르기/재탭 시 선택 타일부터 오른쪽 끝까지만)
   */
  function _getRackSegmentFrom(grid, r, c, maxCols) {
    const startId = grid[_cellKey(r, c)];
    if (!startId) return null;
    let right = c;
    while (right < maxCols - 1 && grid[_cellKey(r, right + 1)]) {
      right++;
    }
    const cells = [];
    const tileIds = [];
    for (let col = c; col <= right; col++) {
      const id = grid[_cellKey(r, col)];
      cells.push({ r, c: col, id });
      tileIds.push(id);
    }
    return { row: r, startCol: c, cells, tileIds };
  }

  /**
   * 2열 랙 배치 보조 (빈칸 없을 시 옆 타일 부드럽게 밀기, 1장 드롭 시 맞교환 가능)
   */
  function _placeBlockOnRackGrid(grid, targetR, targetC, tileIds, allowSwapSingle = false, origSingleCell = null) {
    const L = tileIds.length;
    if (L === 0 || targetR < 0 || targetR >= RACK_ROWS || L > _rackCols) return null;

    const startC = Math.max(0, Math.min(_rackCols - L, targetC));
    const next = _cloneGrid(grid);

    let allEmpty = true;
    for (let i = 0; i < L; i++) {
      if (next[_cellKey(targetR, startC + i)]) {
        allEmpty = false;
        break;
      }
    }
    if (allEmpty) {
      for (let i = 0; i < L; i++) next[_cellKey(targetR, startC + i)] = tileIds[i];
      return { grid: next, startC };
    }

    if (allowSwapSingle && L === 1 && origSingleCell) {
      const occupant = next[_cellKey(targetR, startC)];
      if (occupant) {
        next[_cellKey(targetR, startC)] = tileIds[0];
        next[_cellKey(origSingleCell.r, origSingleCell.c)] = occupant;
        return { grid: next, startC };
      }
    }

    const rowArr = [];
    for (let c = 0; c < _rackCols; c++) rowArr.push(next[_cellKey(targetR, c)] || null);

    const tryShiftRight = () => {
      const arr = [...rowArr];
      const moving = [];
      let scan = startC;
      while (scan < _rackCols) {
        if (arr[scan]) {
          moving.push(arr[scan]);
          arr[scan] = null;
        }
        const neededEnd = startC + L + moving.length;
        if (neededEnd > _rackCols) return null;
        if (scan + 1 >= neededEnd) break;
        scan++;
      }
      for (let i = 0; i < moving.length; i++) {
        if (arr[startC + L + i]) return null;
        arr[startC + L + i] = moving[i];
      }
      for (let i = 0; i < L; i++) arr[startC + i] = tileIds[i];
      return arr;
    };

    const tryShiftLeft = () => {
      const arr = [...rowArr];
      const endC = startC + L - 1;
      const moving = [];
      let scan = endC;
      while (scan >= 0) {
        if (arr[scan]) {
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
      for (let i = 0; i < L; i++) arr[startC + i] = tileIds[i];
      return arr;
    };

    const shifted = tryShiftRight() || tryShiftLeft();
    if (!shifted) return null;

    for (let c = 0; c < _rackCols; c++) {
      if (shifted[c]) next[_cellKey(targetR, c)] = shifted[c];
      else delete next[_cellKey(targetR, c)];
    }
    return { grid: next, startC };
  }

  /* ═══════════════════════════════════════════════════════════════════
     2. 개인 2열 랙 배치 & 123 / 777 자동 정렬 (3장+ 세트만 띄고 나머지 밀착)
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

    const kept = new Set();
    const cleaned = {};
    Object.keys(_rackGrid).forEach(k => {
      const tid = _rackGrid[k];
      if (handSet.has(tid) && !kept.has(tid)) {
        const [rStr, cStr] = k.split(',');
        const r = Number(rStr);
        const c = Number(cStr);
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

    const playableGroups = [];
    const remainder = [];

    if (mode === 'num') {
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
      const byColor = {};
      COLORS.forEach(c => { byColor[c] = []; });
      normals.forEach(id => {
        if (byColor[map[id].color]) byColor[map[id].color].push(id);
      });

      COLORS.forEach(c => {
        let pool = byColor[c];
        while (pool.length >= 3) {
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
      const hasMoreAfter = (idx < playableGroups.length - 1) || (remainder.length > 0);
      if (hasMoreAfter && c < _rackCols) c++;
    });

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
     3. 자유 펠트 테이블 스마트 조작 (자동 정렬·삽입·분할·유효 나머지 합치기)
     ═══════════════════════════════════════════════════════════════════ */
  function _isMeldLockedForPlayer(meld) {
    const me = _getMyPlayer();
    if (!me || me.hasMelded || !meld) return false;
    // 이번 턴 시작부터 있던 기존 테이블 타일이 섞인 세트는 잠김
    return meld.tiles.some(tid => _turnStartTableIds.has(tid));
  }

  /**
   * 테이블 세트에 타일 묶음 삽입 (사용자 편의 극대화:
   * - 직접 지정한 위치가 바로 유효하면 그대로 유지
   * - 그렇지 않고 _validateMeld(flexible)로 유효해지면 자동으로 올바른 자리에 정렬해 꽂아줌!
   */
  function _smartInsertIntoMeld(meld, insertIdx, tileIds) {
    const clean = tileIds.filter(tid => !meld.tiles.includes(tid));
    if (clean.length === 0) return;

    const atExactPos = [...meld.tiles];
    atExactPos.splice(Math.max(0, Math.min(atExactPos.length, insertIdx)), 0, ...clean);

    const strictCheck = _validateMeld(atExactPos, _state.allTilesMap, true);
    if (strictCheck.valid) {
      // 그룹이면 색 순서대로 깔끔하게, 런이면 사용자가 지정한 정확한 순서(와일드 위치 등) 유지
      meld.tiles = strictCheck.type === 'group' ? strictCheck.orderedTiles : atExactPos;
      return;
    }

    // 지정 위치가 어긋났더라도 합쳐서 유효한 그룹/런이 되면 자동으로 올바른 순서로 맞춤
    const flexCheck = _validateMeld(atExactPos, _state.allTilesMap, false);
    if (flexCheck.valid) {
      meld.tiles = flexCheck.orderedTiles;
      return;
    }

    meld.tiles = atExactPos;
  }

  /**
   * 테이블 세트 중간에서 타일(들)을 뺐을 때:
   * - 원래 순서가 깨지지 않았거나(앞/뒤), 빼고 남은 조각들이 합쳐서 유효하면 1세트로 자동 합치기!
   * - 뺐을 때 양쪽이 유효하지 않고 길이가 3장 이상 쪼개진 경우에만(예: 1-2-3-4-5에서 3 빼기) 두 갈래로 분리해 표시
   */
  function _removeTilesFromTableMeld(meldId, tileIdx, count) {
    const mIdx = _state.tableMelds.findIndex(m => m.id === meldId);
    if (mIdx < 0) return;
    const meld = _state.tableMelds[mIdx];

    const leftPart = meld.tiles.slice(0, tileIdx);
    const rightPart = meld.tiles.slice(tileIdx + count);

    if (leftPart.length === 0 && rightPart.length === 0) {
      _state.tableMelds.splice(mIdx, 1);
      return;
    }
    if (leftPart.length === 0) {
      meld.tiles = rightPart;
      return;
    }
    if (rightPart.length === 0) {
      meld.tiles = leftPart;
      return;
    }

    // 중간에서 타일을 빼낸 경우:
    const combined = [...leftPart, ...rightPart];
    const validRemain = _validateMeld(combined, _state.allTilesMap, true);
    if (validRemain.valid) {
      // 나머지로 동작(유효한 세트)되면 자동으로 하나로 합침!
      meld.tiles = validRemain.type === 'group' ? validRemain.orderedTiles : combined;
    } else {
      // 유효한 단일 세트가 아니면 양쪽 조각을 자연스럽게 두 세트로 나눔 (원하는 쪽에 덧붙이기 쉬움)
      _state.tableMelds.splice(
        mIdx,
        1,
        { id: meld.id, tiles: leftPart },
        { id: `m_${Date.now()}_${_meldSeqCounter++}`, tiles: rightPart }
      );
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     4. 초기화 & 생명주기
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
    _lastReportedTurnId = null;
    _lastNotifiedTurnKey = '';
    clearTimeout(_turnChimeTimer);
    _draftBaseSeq = -1;
    _undoStack = [];
    _rackGrid = {};
    _lastMinRackCols = _getMinRackCols();
    _rackCols = _lastMinRackCols;
    _remoteHover = null;
    _localHoverPreview = null;
    _recentMovedIds = new Set();
    _tapSelected = null;
    _cleanupPointerDrag();
    _toggleHostMobileLayoutClass(true);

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
    clearTimeout(_turnChimeTimer);
    clearTimeout(_resizeTimer);
    _unbindGlobalPointerEvents();
    _cleanupPointerDrag();
    _toggleHostMobileLayoutClass(false);
    _playedEventSeq = 0;
    _lastReportedTurnId = null;
    _lastNotifiedTurnKey = '';
    _remoteHover = null;
    _localHoverPreview = null;
    _tapSelected = null;
    if (typeof P2P !== 'undefined' && typeof P2P.offMessage === 'function') {
      P2P.offMessage(_onP2PMessage);
    }
    if (_container) _container.innerHTML = '';
  }

  function _setupInitialDeal() {
    const { map, deck } = _buildDeck();
    _state.allTilesMap = map;
    _state.deck = deck;
    _state.tableMelds = [];
    _state.turnStartMelds = [];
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

    _syncAndRender(true);
    _startTurnTimer();
  }

  function _getMyPlayer() {
    return _state.players.find(p => String(p.id) === _myId) || _state.players[0];
  }

  function _isMyTurn() {
    const cur = _state.players[_state.currentTurnIdx];
    return !_pendingActionLock && _state.phase === 'playing' && !!cur && String(cur.id) === _myId;
  }

  /* ═══════════════════════════════════════════════════════════════════
     5. 호스트 권위 액션 처리 & 실시간 라이브 P2P 중계
     ═══════════════════════════════════════════════════════════════════ */
  function _handleAction(payload, actorId) {
    if (!_isHost || !payload || _state.phase === 'gameover') return;
    const curPlayer = _state.players[_state.currentTurnIdx];
    if (!curPlayer || String(curPlayer.id) !== String(actorId)) return;

    const act = payload.action;

    if (act === 'commit_turn') {
      const check = _validateTurnCommit(
        _state.turnStartMelds,
        curPlayer.tiles,
        payload.tableMelds,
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
      _state.tableMelds = _cloneMelds(check.normalizedMelds);
      _state.turnStartMelds = _cloneMelds(check.normalizedMelds);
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

    if (act === 'draw_pass' || act === 'timeout_penalty') {
      clearInterval(_turnTimer);
      clearTimeout(_botTimer);

      _state.tableMelds = _cloneMelds(_state.turnStartMelds);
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
    _state.turnStartMelds = _cloneMelds(_state.tableMelds);
    const len = _state.players.length;
    for (let i = 1; i <= len; i++) {
      const idx = (_state.currentTurnIdx + i) % len;
      if (!_state.players[idx].eliminated) {
        _state.currentTurnIdx = idx;
        break;
      }
    }
    _syncAndRender(false);
    _startTurnTimer();
  }

  function _finishGame(directWinner, finalActionType = 'gameover', finalCount = 0) {
    clearInterval(_turnTimer);
    clearTimeout(_botTimer);
    _state.phase = 'gameover';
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

    if (_onResult) {
      _endTimer = setTimeout(() => {
        _onResult(!!iWon);
      }, 2800);
    }
  }

  function _broadcastLiveTable(sfxKind = 'drop', movedTileIds = []) {
    if (typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({
        type: 'tilerummy_live',
        actorId: _myId,
        tableMelds: _cloneMelds(_state.tableMelds),
        movedTileIds: [...movedTileIds],
        sfx: sfxKind
      });
    }
  }

  function _broadcastLiveHover(tiles, preview) {
    if (typeof P2P === 'undefined' || typeof P2P.send !== 'function') return;
    if (!tiles || tiles.length === 0 || !preview) {
      if (_lastHoverKey !== '') {
        _lastHoverKey = '';
        P2P.send({ type: 'tilerummy_hover', actorId: _myId, tiles: null });
      }
      return;
    }
    const key = `${preview.targetType}:${preview.meldId || ''}:${preview.index}:${tiles.join('|')}`;
    const now = Date.now();
    if (key === _lastHoverKey || now - _lastHoverSendTs < 65) return;
    _lastHoverKey = key;
    _lastHoverSendTs = now;
    P2P.send({
      type: 'tilerummy_hover',
      actorId: _myId,
      tiles: [...tiles],
      preview
    });
  }

  function _markRecentMoved(ids) {
    _recentMovedIds = new Set(ids || []);
    clearTimeout(_recentMovedTimer);
    if (_recentMovedIds.size > 0) {
      _recentMovedTimer = setTimeout(() => {
        _recentMovedIds = new Set();
        const felt = document.getElementById('tr-table-felt');
        if (felt) felt.querySelectorAll('.is-fresh-drop').forEach(el => el.classList.remove('is-fresh-drop'));
      }, 520);
    }
  }

  /* ═══════════════════════════════════════════════════════════════════
     6. 턴 타이머 & 전략 AI 봇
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
      const delay = 900 + Math.random() * 800;
      _botTimer = setTimeout(() => _executeBotTurn(curPlayer), delay);
      return;
    }

    _turnTimer = setInterval(() => {
      _turnTimeLeft--;
      _updateTurnHud();
      if (_turnTimeLeft <= 0) {
        clearInterval(_turnTimer);
        const dirty = _undoStack.length > 0;
        if (_isHost) {
          _handleAction({ action: 'timeout_penalty', penaltyCount: dirty ? 3 : 1 }, curPlayer.id);
        } else if (String(curPlayer.id) === _myId) {
          _cleanupPointerDrag();
          _dispatchAction({ action: 'timeout_penalty', penaltyCount: dirty ? 3 : 1 });
        }
      }
    }, 1000);
  }

  function _executeBotTurn(bot) {
    if (_state.phase === 'gameover') return;
    const map = _state.allTilesMap;

    if (!bot.hasMelded) {
      const bestPlan = _findBestHandMelds(bot.tiles, map, true);
      if (bestPlan && bestPlan.totalPoints >= INITIAL_MELD_MIN_POINTS && bestPlan.melds.length > 0) {
        const nextMelds = _cloneMelds(_state.turnStartMelds);
        bestPlan.melds.forEach((mTiles, idx) => {
          nextMelds.push({ id: `bm_${Date.now()}_${idx}`, tiles: mTiles });
        });
        _handleAction({ action: 'commit_turn', tableMelds: nextMelds }, bot.id);
      } else {
        _handleAction({ action: 'draw_pass' }, bot.id);
      }
      return;
    }

    const workMelds = _cloneMelds(_state.turnStartMelds);
    let workHand = [...bot.tiles];
    let playedAny = false;

    const handPlan = _findBestHandMelds(workHand, map, false);
    if (handPlan && handPlan.melds.length > 0) {
      const used = new Set();
      handPlan.melds.forEach((mTiles, idx) => {
        workMelds.push({ id: `bm_${Date.now()}_${idx}`, tiles: mTiles });
        mTiles.forEach(id => used.add(id));
      });
      workHand = workHand.filter(id => !used.has(id));
      playedAny = true;
    }

    let extended = true;
    while (extended && workHand.length > 0) {
      extended = false;
      for (let hi = 0; hi < workHand.length; hi++) {
        const tid = workHand[hi];
        let placed = false;
        for (let bi = 0; bi < workMelds.length; bi++) {
          const res = _validateMeld([...workMelds[bi].tiles, tid], map, false);
          if (res.valid) {
            workMelds[bi].tiles = res.orderedTiles;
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

    if (workHand.length >= 2) {
      let borrowed = true;
      while (borrowed && workHand.length >= 2) {
        borrowed = false;
        for (let bi = 0; bi < workMelds.length && !borrowed; bi++) {
          if (workMelds[bi].tiles.length < 4) continue;
          for (let ti = 0; ti < workMelds[bi].tiles.length && !borrowed; ti++) {
            const spareId = workMelds[bi].tiles[ti];
            const rem = workMelds[bi].tiles.filter((_, idx) => idx !== ti);
            const remRes = _validateMeld(rem, map, false);
            if (!remRes.valid) continue;

            for (let a = 0; a < workHand.length && !borrowed; a++) {
              for (let b = a + 1; b < workHand.length && !borrowed; b++) {
                const tRes = _validateMeld([spareId, workHand[a], workHand[b]], map, false);
                if (tRes.valid) {
                  workMelds[bi].tiles = remRes.orderedTiles;
                  workMelds.push({ id: `bm_sp_${Date.now()}_${bi}`, tiles: tRes.orderedTiles });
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
      const check = _validateTurnCommit(_state.turnStartMelds, bot.tiles, workMelds, true, map);
      if (check.ok) {
        _handleAction({ action: 'commit_turn', tableMelds: check.normalizedMelds }, bot.id);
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
     7. 드래프트 Undo/Reset & 자유 테이블·랙 통합 포인터 드래그
     ═══════════════════════════════════════════════════════════════════ */
  function _ensureTurnDraftBase(forceSortRack = false) {
    const me = _getMyPlayer();
    if (!me) return;

    if (_draftBaseSeq !== _state.eventSeq) {
      _draftBaseSeq = _state.eventSeq;
      _turnStartHandSet = new Set(me.tiles);
      _turnStartTableIds = new Set(_getMeldsTileIds(_state.turnStartMelds));
      _turnStartLockedMeldSigs = new Set(_cloneMelds(_state.turnStartMelds).map(m => m.tiles.join(',')));
      _undoStack = [];
      _tapSelected = null;
      _syncRackWithHand(me.tiles, forceSortRack);
    } else if (!_isMyTurn()) {
      _syncRackWithHand(me.tiles, false);
    }
  }

  function _undoLastMove() {
    if (!_isMyTurn() || _undoStack.length === 0) return;
    const prev = _undoStack.pop();
    _state.tableMelds = prev.tableMelds;
    _rackGrid = prev.rackGrid;
    _tapSelected = null;
    if (window.Sound && typeof Sound.playTileReset === 'function') Sound.playTileReset();
    _broadcastLiveTable('reset', []);
    _renderAllBoards();
  }

  function _resetTurnBoard() {
    if (!_isMyTurn() || _undoStack.length === 0) return;
    _state.tableMelds = _cloneMelds(_state.turnStartMelds);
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
      }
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
        if (hit.x >= r.left - 16 && hit.x <= r.right + 16) {
          const edge = 34;
          if (hit.y >= r.top - 12 && hit.y < r.top + edge && tScroll.scrollTop > 0) {
            tScroll.scrollTop = Math.max(0, tScroll.scrollTop - 7);
          } else if (hit.y <= r.bottom + 12 && hit.y > r.bottom - edge && tScroll.scrollTop + tScroll.clientHeight < tScroll.scrollHeight) {
            tScroll.scrollTop += 7;
          }
        }
      }

      const rScroll = document.getElementById('tr-rack-scroll');
      if (rScroll && typeof rScroll.getBoundingClientRect === 'function') {
        const r = rScroll.getBoundingClientRect();
        if (hit.y >= r.top - 14 && hit.y <= r.bottom + 14) {
          const edge = 30;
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
    _localHoverPreview = null;
    if (_dragGhostEl && _dragGhostEl.parentNode) {
      _dragGhostEl.parentNode.removeChild(_dragGhostEl);
    }
    _dragGhostEl = null;
    _clearRackPreviewClasses();
  }

  function _onTilePointerDown(e, meta) {
    if (_state.phase === 'gameover' || _pendingActionLock) return;
    if (e.button !== undefined && e.button !== 0) return;

    const myTurn = _isMyTurn();
    const me = _getMyPlayer();

    if (meta.source === 'table') {
      if (!myTurn) return;
      const meld = _state.tableMelds.find(m => m.id === meta.meldId);
      if (me && !me.hasMelded && _isMeldLockedForPlayer(meld)) {
        if (window.Sound && typeof Sound.playTileInvalid === 'function') Sound.playTileInvalid();
        _pulseScoreMeter();
        return;
      }
    }

    e.preventDefault();
    e.stopPropagation();

    if (window.Sound && typeof Sound.playTilePickup === 'function') {
      Sound.playTilePickup(false);
    }

    const isTouch = e.pointerType === 'touch';
    const ps = {
      pointerId: e.pointerId,
      isTouch,
      source: meta.source,
      meldId: meta.meldId || null,
      tileIdx: meta.tileIdx ?? 0,
      r: meta.r ?? 0,
      c: meta.c ?? 0,
      tileId: meta.tileId,
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      dragging: false,
      isGroup: false,
      pickupSfxPlayed: true,
      liftedIds: [],
      rackCells: [],
      anchorOffset: 0,
      savedMelds: null,
      savedRack: null,
      lastHoverKey: '',
      longPressTimer: null
    };

    // 320ms 꾹 누르기 -> 선택한 타일부터 오른쪽 묶음 전체 들기!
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

    let liftedIds = [ps.tileId];
    let anchorOffset = 0;
    let rackCells = ps.source === 'rack' ? [{ r: ps.r, c: ps.c, id: ps.tileId }] : [];

    if (pickGroup) {
      if (ps.source === 'table') {
        const meld = _state.tableMelds.find(m => m.id === ps.meldId);
        if (meld) {
          const tail = meld.tiles.slice(ps.tileIdx);
          if (tail.length > 1) {
            liftedIds = tail;
            ps.isGroup = true;
          }
        }
      } else {
        const seg = _getRackSegmentFrom(_rackGrid, ps.r, ps.c, _rackCols);
        if (seg && seg.cells.length > 1) {
          liftedIds = seg.tileIds;
          rackCells = seg.cells;
          ps.isGroup = true;
        }
      }
    } else if (_tapSelected && _tapSelected.source === ps.source && _tapSelected.tileIds.includes(ps.tileId) && _tapSelected.tileIds.length > 1) {
      liftedIds = [..._tapSelected.tileIds];
      if (ps.source === 'rack') rackCells = [...(_tapSelected.rackCells || [])];
      anchorOffset = Math.max(0, liftedIds.indexOf(ps.tileId));
      ps.isGroup = true;
    }

    ps.dragging = true;
    ps.liftedIds = liftedIds;
    ps.rackCells = rackCells;
    ps.anchorOffset = anchorOffset;
    ps.savedMelds = _cloneMelds(_state.tableMelds);
    ps.savedRack = _cloneGrid(_rackGrid);
    _tapSelected = null;

    if (ps.source === 'table') {
      const meld = _state.tableMelds.find(m => m.id === ps.meldId);
      const startIdx = meld ? meld.tiles.indexOf(liftedIds[0]) : -1;
      if (meld && startIdx >= 0) {
        _removeTilesFromTableMeld(meld.id, startIdx, liftedIds.length);
      }
    } else {
      rackCells.forEach(cell => delete _rackGrid[_cellKey(cell.r, cell.c)]);
    }

    if (ps.isGroup) {
      if (ps.isTouch && pickGroup && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try { navigator.vibrate(14); } catch (_) {}
      }
      if (window.Sound && typeof Sound.playTileGroupPickup === 'function') Sound.playTileGroupPickup(false);
    } else if (!ps.pickupSfxPlayed) {
      if (window.Sound && typeof Sound.playTilePickup === 'function') Sound.playTilePickup(false);
    }

    if (ps.source === 'table' && _isMyTurn()) {
      _broadcastLiveTable(ps.isGroup ? 'group_pickup' : 'pickup', []);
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
    ghost.innerHTML = ps.liftedIds.map(id => _renderTileHtml(id, false)).join('');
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

  /**
   * 자유 펠트 테이블 위 커서 좌표를 분석하여 가장 직관적인 삽입 대상 찾기:
   * 1) 기존 세트 위(또는 타일 바로 좌/우 여유 이내) -> 해당 세트의 정확한 타일 인덱스 삽입 (기존 세트는 옆으로 밀림)
   * 2) 두 세트 사이 또는 줄 빈 공간 -> 해당 위치에 새 세트 생성 (뒤 세트들이 자동으로 옆으로 밀림)
   */
  function _hitTestFreeTableTarget(clientX, clientY, isTouch = false) {
    const felt = document.getElementById('tr-table-felt');
    if (!felt || typeof felt.getBoundingClientRect !== 'function') return null;
    const scrollBox = document.getElementById('tr-table-scroll');
    const feltRect = felt.getBoundingClientRect();
    const zoneRect = (scrollBox && typeof scrollBox.getBoundingClientRect === 'function')
      ? scrollBox.getBoundingClientRect()
      : feltRect;
    const outerLeft = Math.min(feltRect.left, zoneRect.left);
    const outerRight = Math.max(feltRect.right, zoneRect.right);
    const outerTop = Math.min(feltRect.top, zoneRect.top);
    const outerBottom = Math.max(feltRect.bottom, zoneRect.bottom);
    const edgePad = isTouch ? 16 : 12;
    if (clientX < outerLeft - edgePad || clientX > outerRight + edgePad ||
        clientY < outerTop - edgePad || clientY > outerBottom + edgePad) {
      return null;
    }

    const me = _getMyPlayer();
    const meldEls = Array.from(felt.querySelectorAll('.tr-meld-cluster'));
    const meldPadX = isTouch ? 18 : 16;
    const meldPadY = isTouch ? 16 : 12;

    // 1. 기존 세트 근처/내부 히트 판정 (앞뒤 여유 포함 -> 손쉽게 끝에 붙이기 가능!)
    for (let mi = 0; mi < meldEls.length; mi++) {
      const mEl = meldEls[mi];
      const mRect = mEl.getBoundingClientRect();
      if (clientY >= mRect.top - meldPadY && clientY <= mRect.bottom + meldPadY &&
          clientX >= mRect.left - meldPadX && clientX <= mRect.right + meldPadX) {
        const meldId = mEl.dataset.mid;
        const meldObj = _state.tableMelds.find(m => m.id === meldId);
        if (meldObj && !(me && !me.hasMelded && _isMeldLockedForPlayer(meldObj))) {
          const tileEls = Array.from(mEl.querySelectorAll('.tr-tile'));
          let insertIdx = tileEls.length;
          for (let ti = 0; ti < tileEls.length; ti++) {
            const tRect = tileEls[ti].getBoundingClientRect();
            const midX = tRect.left + tRect.width / 2;
            if (clientX < midX) {
              insertIdx = ti;
              break;
            }
          }
          return { zone: 'table', targetType: 'meld', meldId, index: insertIdx };
        }
      }
    }

    // 2. 세트와 세트 사이의 빈 공간 판정 -> 그 자리에 새 세트를 만들어 뒤 세트들을 자동으로 옆으로 밀어줌
    let betweenIdx = meldEls.length;
    for (let mi = 0; mi < meldEls.length; mi++) {
      const mRect = meldEls[mi].getBoundingClientRect();
      // 커서보다 아래쪽 줄에 있는 첫 세트 앞, 또는 같은 줄에서 커서 오른쪽에 있는 세트 앞
      if (clientY < mRect.top - 8) {
        betweenIdx = mi;
        break;
      }
      if (clientY <= mRect.bottom + 8 && clientX < mRect.left) {
        betweenIdx = mi;
        break;
      }
    }

    return {
      zone: 'table',
      targetType: betweenIdx < meldEls.length ? 'between' : 'end',
      meldId: null,
      index: betweenIdx
    };
  }

  function _hitTestRackCell(clientX, clientY, anchorOffset, blockLen, isTouch = false) {
    const el = document.getElementById('tr-rack-grid');
    if (!el || typeof el.getBoundingClientRect !== 'function') return null;
    const rect = el.getBoundingClientRect();
    const pad = isTouch ? 14 : 8;
    if (clientX < rect.left - pad || clientX > rect.right + pad || clientY < rect.top - pad || clientY > rect.bottom + pad) {
      return null;
    }
    const cellW = rect.width / _rackCols;
    const cellH = rect.height / RACK_ROWS;
    const r = Math.max(0, Math.min(RACK_ROWS - 1, Math.floor((clientY - rect.top) / cellH)));
    const c = Math.max(0, Math.min(_rackCols - blockLen, Math.floor((clientX - rect.left) / cellW) - anchorOffset));
    return { zone: 'rack', r, c };
  }

  function _clearRackPreviewClasses() {
    const rg = document.getElementById('tr-rack-grid');
    if (rg) {
      rg.querySelectorAll('.is-drop-ok, .is-drop-bad').forEach(el => {
        el.classList.remove('is-drop-ok', 'is-drop-bad');
      });
    }
  }

  function _onWindowPointerMove(e) {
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

    const hit = _getDragHitPoint(ps, ps.curX, ps.curY);
    const myTurn = _isMyTurn();

    let tableHit = null;
    if (myTurn) {
      tableHit = _hitTestFreeTableTarget(hit.x, hit.y, ps.isTouch);
    }
    const rackHit = !tableHit ? _hitTestRackCell(hit.x, hit.y, ps.anchorOffset, ps.liftedIds.length, ps.isTouch) : null;

    const hoverKey = tableHit
      ? `table:${tableHit.targetType}:${tableHit.meldId || ''}:${tableHit.index}`
      : (rackHit ? `rack:${rackHit.r},${rackHit.c}` : '');

    if (hoverKey !== ps.lastHoverKey) {
      ps.lastHoverKey = hoverKey;
      _clearRackPreviewClasses();

      if (tableHit) {
        _localHoverPreview = tableHit;
        _renderTableFelt();
        if (window.Sound && typeof Sound.playTileSlide === 'function') Sound.playTileSlide(false);
        _broadcastLiveHover(ps.liftedIds, tableHit);
      } else {
        if (_localHoverPreview) {
          _localHoverPreview = null;
          _renderTableFelt();
        }
        if (myTurn) _broadcastLiveHover(null, null);

        if (rackHit) {
          const cannotReturn = ps.liftedIds.some(tid => _turnStartTableIds.has(tid));
          const origSingle = (ps.source === 'rack' && ps.liftedIds.length === 1) ? ps.rackCells[0] : null;
          const ok = !cannotReturn && !!_placeBlockOnRackGrid(_rackGrid, rackHit.r, rackHit.c, ps.liftedIds, true, origSingle);
          const rg = document.getElementById('tr-rack-grid');
          if (rg) {
            for (let i = 0; i < ps.liftedIds.length; i++) {
              const cellEl = rg.querySelector(`[data-rc="${rackHit.r},${rackHit.c + i}"]`);
              if (cellEl) cellEl.classList.add(ok ? 'is-drop-ok' : 'is-drop-bad');
            }
          }
          if (window.Sound && typeof Sound.playTileSlide === 'function') Sound.playTileSlide(false);
        }
      }
    }
  }

  function _onWindowPointerUp(e) {
    const ps = _pointerState;
    if (!ps || (ps.pointerId !== undefined && e.pointerId !== ps.pointerId)) return;

    if (ps.longPressTimer) {
      clearTimeout(ps.longPressTimer);
      ps.longPressTimer = null;
    }

    if (!ps.dragging) {
      _handleQuickTapTile(ps);
      _cleanupPointerDrag();
      return;
    }

    const hit = _getDragHitPoint(ps, e.clientX, e.clientY);
    const myTurn = _isMyTurn();
    const tableHit = myTurn ? _hitTestFreeTableTarget(hit.x, hit.y, ps.isTouch) : null;
    const rackHit = !tableHit ? _hitTestRackCell(hit.x, hit.y, ps.anchorOffset, ps.liftedIds.length, ps.isTouch) : null;

    if (myTurn) _broadcastLiveHover(null, null);

    let committed = false;
    if (tableHit) {
      if (tableHit.targetType === 'meld') {
        const destMeld = _state.tableMelds.find(m => m.id === tableHit.meldId);
        if (destMeld) {
          _smartInsertIntoMeld(destMeld, tableHit.index, ps.liftedIds);
          committed = true;
        }
      } else {
        const newMeld = { id: `m_${Date.now()}_${_meldSeqCounter++}`, tiles: [...ps.liftedIds] };
        const idx = Math.max(0, Math.min(_state.tableMelds.length, tableHit.index));
        _state.tableMelds.splice(idx, 0, newMeld);
        committed = true;
      }

      if (committed) {
        _undoStack.push({ tableMelds: ps.savedMelds, rackGrid: ps.savedRack });
        if (_undoStack.length > 50) _undoStack.shift();
        _markRecentMoved(ps.liftedIds);
        if (window.Sound && typeof Sound.playTileDrop === 'function') Sound.playTileDrop(ps.liftedIds.length, false);
        _broadcastLiveTable('drop', ps.liftedIds);
      }
    } else if (rackHit) {
      const cannotReturn = ps.liftedIds.some(tid => _turnStartTableIds.has(tid));
      const origSingle = (ps.source === 'rack' && ps.liftedIds.length === 1) ? ps.rackCells[0] : null;
      const placed = !cannotReturn
        ? _placeBlockOnRackGrid(_rackGrid, rackHit.r, rackHit.c, ps.liftedIds, true, origSingle)
        : null;
      if (placed) {
        if (ps.source === 'table' && myTurn) {
          _undoStack.push({ tableMelds: ps.savedMelds, rackGrid: ps.savedRack });
          if (_undoStack.length > 50) _undoStack.shift();
          _broadcastLiveTable('drop', []);
        }
        _rackGrid = placed.grid;
        if (window.Sound && typeof Sound.playTileDrop === 'function') Sound.playTileDrop(ps.liftedIds.length, false);
        committed = true;
      }
    }

    if (!committed) {
      _state.tableMelds = ps.savedMelds;
      _rackGrid = ps.savedRack;
      if (window.Sound && typeof Sound.playTileInvalid === 'function') Sound.playTileInvalid();
      if (ps.source === 'table' && myTurn) {
        _broadcastLiveTable('reset', []);
      }
    }

    _cleanupPointerDrag();
    _renderAllBoards();
  }

  function _onWindowPointerCancel() {
    const ps = _pointerState;
    if (!ps) return;
    if (ps.dragging) {
      _state.tableMelds = ps.savedMelds;
      _rackGrid = ps.savedRack;
      if (_isMyTurn()) {
        _broadcastLiveHover(null, null);
        if (ps.source === 'table') _broadcastLiveTable('reset', []);
      }
    }
    _cleanupPointerDrag();
    _renderAllBoards();
  }

  function _handleQuickTapTile(ps) {
    // 선택 상태에서 다른 테이블 세트 타일을 탭한 경우 -> 사용자 편의상 해당 세트 끝에 바로 붙이기!
    if (_tapSelected && _tapSelected.source !== ps.source && ps.source === 'table' && _isMyTurn()) {
      const destMeld = _state.tableMelds.find(m => m.id === ps.meldId);
      const me = _getMyPlayer();
      if (destMeld && !(me && !me.hasMelded && _isMeldLockedForPlayer(destMeld))) {
        _moveTapSelectedToTable({ targetType: 'meld', meldId: destMeld.id, index: destMeld.tiles.length });
        return;
      }
    }

    if (_tapSelected && _tapSelected.source === ps.source && _tapSelected.tileIds.length === 1 && _tapSelected.tileIds[0] === ps.tileId) {
      // 재탭 -> 누른 타일부터 오른쪽 묶음 선택
      if (ps.source === 'table') {
        const meld = _state.tableMelds.find(m => m.id === ps.meldId);
        if (meld) {
          const tail = meld.tiles.slice(ps.tileIdx);
          if (tail.length > 1) {
            _tapSelected = { source: 'table', meldId: meld.id, tileIdx: ps.tileIdx, tileIds: tail };
            if (window.Sound && typeof Sound.playTileGroupPickup === 'function') Sound.playTileGroupPickup(false);
            _renderAllBoards();
            return;
          }
        }
        _tapSelected = null;
      } else {
        const seg = _getRackSegmentFrom(_rackGrid, ps.r, ps.c, _rackCols);
        if (seg && seg.cells.length > 1) {
          _tapSelected = { source: 'rack', tileIds: seg.tileIds, rackCells: seg.cells };
          if (window.Sound && typeof Sound.playTileGroupPickup === 'function') Sound.playTileGroupPickup(false);
          _renderAllBoards();
          return;
        }
        _tapSelected = null;
      }
    } else if (_tapSelected && _tapSelected.tileIds.includes(ps.tileId)) {
      _tapSelected = null;
    } else {
      if (ps.source === 'table') {
        _tapSelected = { source: 'table', meldId: ps.meldId, tileIdx: ps.tileIdx, tileIds: [ps.tileId] };
      } else {
        _tapSelected = { source: 'rack', tileIds: [ps.tileId], rackCells: [{ r: ps.r, c: ps.c, id: ps.tileId }] };
      }
    }
    _renderAllBoards();
  }

  function _moveTapSelectedToTable(target) {
    if (!_tapSelected || !_isMyTurn() || _pendingActionLock) return;
    const sel = _tapSelected;
    const savedMelds = _cloneMelds(_state.tableMelds);
    const savedRack = _cloneGrid(_rackGrid);

    if (sel.source === 'table') {
      const srcMeld = _state.tableMelds.find(m => m.id === sel.meldId);
      const startIdx = srcMeld ? srcMeld.tiles.indexOf(sel.tileIds[0]) : -1;
      if (srcMeld && startIdx >= 0) {
        _removeTilesFromTableMeld(srcMeld.id, startIdx, sel.tileIds.length);
      }
    } else {
      (sel.rackCells || []).forEach(cell => delete _rackGrid[_cellKey(cell.r, cell.c)]);
    }

    if (target.targetType === 'meld') {
      const destMeld = _state.tableMelds.find(m => m.id === target.meldId);
      if (destMeld) {
        _smartInsertIntoMeld(destMeld, target.index, sel.tileIds);
      } else {
        _state.tableMelds.push({ id: `m_${Date.now()}_${_meldSeqCounter++}`, tiles: [...sel.tileIds] });
      }
    } else {
      const newMeld = { id: `m_${Date.now()}_${_meldSeqCounter++}`, tiles: [...sel.tileIds] };
      const idx = Math.max(0, Math.min(_state.tableMelds.length, target.index ?? _state.tableMelds.length));
      _state.tableMelds.splice(idx, 0, newMeld);
    }

    _undoStack.push({ tableMelds: savedMelds, rackGrid: savedRack });
    if (_undoStack.length > 50) _undoStack.shift();
    _markRecentMoved(sel.tileIds);
    _tapSelected = null;
    if (window.Sound && typeof Sound.playTileDrop === 'function') Sound.playTileDrop(sel.tileIds.length, false);
    _broadcastLiveTable('drop', sel.tileIds);
    _renderAllBoards();
  }

  function _onRackEmptyCellClick(r, c) {
    if (!_tapSelected || _state.phase === 'gameover' || _pendingActionLock) return;
    const sel = _tapSelected;
    if (sel.tileIds.some(tid => _turnStartTableIds.has(tid))) {
      if (window.Sound && typeof Sound.playTileInvalid === 'function') Sound.playTileInvalid();
      return;
    }

    const savedMelds = _cloneMelds(_state.tableMelds);
    const savedRack = _cloneGrid(_rackGrid);
    if (sel.source === 'table') {
      const srcMeld = _state.tableMelds.find(m => m.id === sel.meldId);
      const startIdx = srcMeld ? srcMeld.tiles.indexOf(sel.tileIds[0]) : -1;
      if (srcMeld && startIdx >= 0) {
        _removeTilesFromTableMeld(srcMeld.id, startIdx, sel.tileIds.length);
      }
    } else {
      (sel.rackCells || []).forEach(cell => delete _rackGrid[_cellKey(cell.r, cell.c)]);
    }

    const placed = _placeBlockOnRackGrid(_rackGrid, r, c, sel.tileIds, false, null);
    if (!placed) {
      _state.tableMelds = savedMelds;
      _rackGrid = savedRack;
      if (window.Sound && typeof Sound.playTileInvalid === 'function') Sound.playTileInvalid();
    } else {
      if (sel.source === 'table' && _isMyTurn()) {
        _undoStack.push({ tableMelds: savedMelds, rackGrid: savedRack });
        _broadcastLiveTable('drop', []);
      }
      _rackGrid = placed.grid;
      _tapSelected = null;
      if (window.Sound && typeof Sound.playTileDrop === 'function') Sound.playTileDrop(sel.tileIds.length, false);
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
     8. UI 셸 & 자유 펠트 테이블 / 2열 랙 렌더링
     ═══════════════════════════════════════════════════════════════════ */
  function _renderShell() {
    if (!_container) return;

    _container.innerHTML = `
      <div class="tilerummy-wrap">
        <div class="tilerummy-hud-bar game-hud-bar">
          <div class="turn-indicator" id="tr-turn-indicator">
            <span class="turn-label" id="tr-turn-label">
              <i class="fa-solid fa-layer-group"></i>
              <span id="tr-turn-text">준비 중...</span>
            </span>
          </div>
          <div class="game-hud-group">
            <span class="game-hud-pill is-neutral" id="tr-deck-pill">타일 0</span>
            <button type="button" class="btn-hud-action" id="btn-tr-rules">
              <i class="fa-solid fa-book-open"></i> <span>규칙</span>
            </button>
          </div>
        </div>

        <div class="tilerummy-board card">
          <div class="tr-players-bar" id="tr-players-bar"></div>

          <!-- 격자선 없는 자유 펠트 테이블 -->
          <div class="tr-table-zone" id="tr-table-zone">
            <div class="tr-table-scroll" id="tr-table-scroll">
              <div class="tr-table-felt" id="tr-table-felt"></div>
            </div>
          </div>

          <div class="tr-gameover-bar hidden" id="tr-gameover-bar"></div>

          <!-- 2열 자유 타일 랙 & 고정 컨트롤 바 -->
          <div class="tr-my-rack-card" id="tr-my-rack-card">
            <div class="tr-rack-toolbar" id="tr-rack-toolbar">
              <div class="tr-rack-tools-left">
                <button type="button" class="tr-sort-btn active" id="btn-tr-sort-color">123</button>
                <button type="button" class="tr-sort-btn" id="btn-tr-sort-num">777</button>
              </div>
              <div class="tr-rack-tools-right" id="tr-action-row"></div>
            </div>
            <div class="tr-rack-scroll" id="tr-rack-scroll">
              <div class="tr-rack-grid" id="tr-rack-grid"></div>
            </div>
          </div>
        </div>

        <div class="tr-rules-modal hidden" id="tr-rules-modal">
          <div class="tr-rules-content card">
            <div class="tr-rules-header">
              <span><i class="fa-solid fa-layer-group" style="color:var(--green);"></i> 타일 러미 규칙</span>
              <button type="button" class="btn-icon sm" id="btn-close-tr-rules"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="tr-rules-body">
              <p><strong>1. 자유 펠트 테이블</strong>: 격자 제약 없이 아무 빈 곳이나 기존 세트 위에 타일을 끌어다 놓으면 자동으로 자리가 잡히고 옆 세트는 자연스럽게 밀립니다.</p>
              <p><strong>2. 세트 조합 (3장 이상)</strong>: <strong>그룹</strong>(같은 숫자·다른 색 3~4장) 또는 <strong>런</strong>(같은 색 연속 오름차순 3장 이상, 13→1 불가)을 만드세요.</p>
              <p><strong>3. 최초 등록 (30점)</strong>: 처음에는 내 타일로만 합계 30점 이상을 등록해야 합니다. 이후엔 테이블을 자유롭게 분할·교체·재활용할 수 있습니다.</p>
              <p><strong>4. 꾹 누르기 & 자동 합침</strong>: 타일을 <strong>꾹 누르면(0.3초)</strong> 그 타일부터 오른쪽 연결 묶음이 한꺼번에 들립니다. 4장 세트 중간을 빼내면 남은 3장은 자동으로 합쳐집니다.</p>
              <p><strong>5. 승리 조건</strong>: 내 타일을 모두 털면 승리! 덱 소진 전원 패스 시 남은 점수(★=30점) 최소자가 승리합니다.</p>
            </div>
          </div>
        </div>
      </div>
    `;

    const btnColor = document.getElementById('btn-tr-sort-color');
    const btnNum = document.getElementById('btn-tr-sort-num');
    if (btnColor) {
      btnColor.addEventListener('click', () => {
        _rackSortMode = 'color';
        _arrangeRackSorted(_getGridTileIds(_rackGrid), 'color');
        _tapSelected = null;
        if (window.Sound && typeof Sound.playTileSort === 'function') Sound.playTileSort();
        _updateSortButtons();
        _renderAllBoards();
      });
    }
    if (btnNum) {
      btnNum.addEventListener('click', () => {
        _rackSortMode = 'num';
        _arrangeRackSorted(_getGridTileIds(_rackGrid), 'num');
        _tapSelected = null;
        if (window.Sound && typeof Sound.playTileSort === 'function') Sound.playTileSort();
        _updateSortButtons();
        _renderAllBoards();
      });
    }

    const felt = document.getElementById('tr-table-felt');
    if (felt) {
      felt.addEventListener('click', (e) => {
        if (!_tapSelected || !_isMyTurn() || _pendingActionLock) return;
        if (e.target && typeof e.target.closest === 'function' && e.target.closest('.tr-tile')) return;
        const target = _hitTestFreeTableTarget(e.clientX, e.clientY, true);
        if (target) {
          _moveTapSelectedToTable(target);
        }
      });
    }

    const rulesBtn = document.getElementById('btn-tr-rules');
    const rulesModal = document.getElementById('tr-rules-modal');
    const closeRules = document.getElementById('btn-close-tr-rules');
    if (rulesBtn && rulesModal) {
      rulesBtn.addEventListener('click', () => {
        if (window.Sound && typeof Sound.playPop === 'function') Sound.playPop();
        rulesModal.classList.remove('hidden');
      });
      rulesModal.addEventListener('click', (e) => {
        if (e.target === rulesModal) {
          if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();
          rulesModal.classList.add('hidden');
        }
      });
    }
    if (closeRules && rulesModal) {
      closeRules.addEventListener('click', () => {
        if (window.Sound && typeof Sound.playClick === 'function') Sound.playClick();
        rulesModal.classList.add('hidden');
      });
    }
  }

  function _updateSortButtons() {
    const btnColor = document.getElementById('btn-tr-sort-color');
    const btnNum = document.getElementById('btn-tr-sort-num');
    if (btnColor) btnColor.classList.toggle('active', _rackSortMode === 'color');
    if (btnNum) btnNum.classList.toggle('active', _rackSortMode === 'num');
  }

  function _renderTileHtml(tid, isRack) {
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
    if (_state.eventSeq > _playedEventSeq && _state.lastPlayedTileIds && _state.lastPlayedTileIds.length > 0) {
      _markRecentMoved(_state.lastPlayedTileIds);
    }

    _renderAllBoards();

    const curPlayer = _state.players[_state.currentTurnIdx];
    const isNewEv = _state.eventSeq > _playedEventSeq;
    if (isNewEv) {
      _playSyncedEventSfx(_state.lastEvent);
    }

    if (_state.phase === 'playing' && curPlayer) {
      const turnKey = `${_state.eventSeq}:${curPlayer.id}`;
      if (turnKey !== _lastNotifiedTurnKey) {
        _lastNotifiedTurnKey = turnKey;
        if (String(curPlayer.id) === _myId && window.Sound && typeof Sound.playTurnNotify === 'function') {
          const evType = _state.lastEvent && _state.lastEvent.type;
          const delayMs = (isNewEv && evType && evType !== 'deal') ? 190 : 60;
          clearTimeout(_turnChimeTimer);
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

    if (_isHost && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
      P2P.send({ type: 'tilerummy_sync', state: _state });
    }
  }

  function _playSyncedEventSfx(ev) {
    if (!ev || !window.Sound) return;
    const isRemote = ev.actorId && String(ev.actorId) !== _myId;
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
    _renderPlayersBar();
    _renderTableFelt();
    _renderRackGrid();
    _renderActionControls();
    _updateTurnHud();
  }

  function _renderPlayersBar() {
    const bar = document.getElementById('tr-players-bar');
    if (!bar) return;
    const curPlayer = _state.players[_state.currentTurnIdx];
    const myTurn = _isMyTurn();

    bar.innerHTML = _state.players.map(p => {
      const isTurn = _state.phase === 'playing' && curPlayer && String(curPlayer.id) === String(p.id);
      const isMe = String(p.id) === _myId;
      const isWin = _state.winnerId && String(_state.winnerId) === String(p.id);
      let tileCount = p.tiles.length;
      if (isMe && myTurn) {
        tileCount = _getGridTileIds(_rackGrid).length;
      } else if (isTurn && _state.phase === 'playing') {
        const placedNow = _getMeldsTileIds(_state.tableMelds).filter(id => !_turnStartTableIds.has(id)).length;
        tileCount = Math.max(0, p.tiles.length - placedNow);
      }

      return `
        <div class="tr-player-chip ${isTurn ? 'is-turn' : ''} ${isMe ? 'is-me' : ''} ${p.eliminated ? 'is-out' : ''} ${isWin ? 'is-win' : ''}">
          <span class="tr-p-dot ${p.hasMelded ? 'is-on' : ''}" title="${p.hasMelded ? '등록 완료' : '미등록'}"></span>
          <span class="tr-p-name">${_escapeHtml(p.name)}</span>
          <span class="tr-p-count">${tileCount}</span>
        </div>
      `;
    }).join('');

    const goBar = document.getElementById('tr-gameover-bar');
    if (goBar) {
      if (_state.phase === 'gameover' && _state.finalScores) {
        goBar.classList.remove('hidden');
        goBar.innerHTML = _state.finalScores.map(r => `
          <span class="tr-final-pill ${r.isWinner ? 'is-win' : ''}">
            ${r.isWinner ? '<i class="fa-solid fa-trophy"></i> ' : ''}${_escapeHtml(r.name)} (${r.remainingCount}장 · ${r.score}점)
          </span>
        `).join('');
      } else {
        goBar.classList.add('hidden');
        goBar.innerHTML = '';
      }
    }
  }

  function _renderTableFelt() {
    const felt = document.getElementById('tr-table-felt');
    if (!felt) return;

    const myTurn = _isMyTurn();
    const preview = _localHoverPreview || (_remoteHover && String(_remoteHover.actorId) !== _myId ? _remoteHover.preview : null);
    const previewTiles = _localHoverPreview
      ? (_pointerState ? _pointerState.liftedIds : [])
      : (_remoteHover && String(_remoteHover.actorId) !== _myId ? _remoteHover.tiles : null);

    let html = '';
    const melds = _state.tableMelds || [];

    melds.forEach((meld, mIdx) => {
      if (preview && preview.targetType === 'between' && preview.index === mIdx) {
        if (previewTiles && previewTiles.length > 0 && !_localHoverPreview) {
          html += `<div class="tr-meld-cluster is-remote-ghost-cluster">${previewTiles.map(id => _renderTileHtml(id, false)).join('')}</div>`;
        } else {
          html += `<div class="tr-felt-insert-cluster"></div>`;
        }
      }

      const check = _validateMeld(meld.tiles, _state.allTilesMap, true);
      const locked = myTurn && _isMeldLockedForPlayer(meld);
      const tilesHtml = [];

      meld.tiles.forEach((tid, tIdx) => {
        if (preview && preview.targetType === 'meld' && preview.meldId === meld.id && preview.index === tIdx) {
          if (!_localHoverPreview && previewTiles && previewTiles.length > 0) {
            tilesHtml.push(previewTiles.map(pid => `<div class="tr-remote-inline-ghost">${_renderTileHtml(pid, false)}</div>`).join(''));
          } else {
            tilesHtml.push(`<span class="tr-tile-insert-gap"></span>`);
          }
        }

        const m = _state.allTilesMap[tid];
        if (!m) return;
        const colorCls = m.isJoker ? `is-joker-${m.variant || 'dark'}` : `is-${m.color}`;
        const fromMyHand = myTurn && _turnStartHandSet.has(tid);
        const isSel = _tapSelected && _tapSelected.source === 'table' && _tapSelected.tileIds.includes(tid);
        const isFresh = _recentMovedIds.has(tid);

        tilesHtml.push(`
          <button type="button"
            class="tr-tile is-board ${colorCls} ${locked ? 'is-locked' : ''} ${fromMyHand ? 'is-my-draft' : ''} ${isSel ? 'is-selected' : ''} ${isFresh ? 'is-fresh-drop' : ''}"
            data-src="table" data-mid="${_escapeHtml(meld.id)}" data-tidx="${tIdx}" data-tid="${_escapeHtml(tid)}"
            ${(!myTurn || locked) ? 'data-non-drag="1"' : ''}>
            <span class="tr-tile-num">${m.isJoker ? '<i class="fa-solid fa-star"></i>' : m.num}</span>
            <span class="tr-tile-dot"></span>
          </button>
        `);
      });

      if (preview && preview.targetType === 'meld' && preview.meldId === meld.id && preview.index >= meld.tiles.length) {
        if (!_localHoverPreview && previewTiles && previewTiles.length > 0) {
          tilesHtml.push(previewTiles.map(pid => `<div class="tr-remote-inline-ghost">${_renderTileHtml(pid, false)}</div>`).join(''));
        } else {
          tilesHtml.push(`<span class="tr-tile-insert-gap"></span>`);
        }
      }

      html += `
        <div class="tr-meld-cluster ${check.valid ? 'is-valid' : 'is-invalid'} ${locked ? 'is-locked' : ''}" data-mid="${_escapeHtml(meld.id)}">
          ${tilesHtml.join('')}
        </div>
      `;
    });

    if (preview && preview.targetType === 'end') {
      if (!_localHoverPreview && previewTiles && previewTiles.length > 0) {
        html += `<div class="tr-meld-cluster is-remote-ghost-cluster">${previewTiles.map(id => _renderTileHtml(id, false)).join('')}</div>`;
      } else {
        html += `<div class="tr-felt-insert-cluster"></div>`;
      }
    }

    felt.innerHTML = html;

    felt.querySelectorAll('.tr-tile[data-src="table"]').forEach(btn => {
      btn.addEventListener('pointerdown', (e) => {
        _onTilePointerDown(e, {
          source: 'table',
          meldId: btn.dataset.mid,
          tileIdx: Number(btn.dataset.tidx),
          tileId: btn.dataset.tid
        });
      });
    });
  }

  function _renderRackGrid() {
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

          html += `
            <div class="tr-rack-cell has-tile" data-rc="${key}">
              <button type="button"
                class="tr-tile is-rack ${colorCls} ${isSel ? 'is-selected' : ''}"
                data-src="rack" data-r="${r}" data-c="${c}" data-tid="${_escapeHtml(tid)}">
                <span class="tr-tile-num">${m.isJoker ? '<i class="fa-solid fa-star"></i>' : m.num}</span>
                <span class="tr-tile-dot"></span>
              </button>
            </div>
          `;
        } else {
          html += `<div class="tr-rack-cell is-empty" data-rc="${key}" data-r="${r}" data-c="${c}"></div>`;
        }
      }
    }

    rackEl.innerHTML = html;

    rackEl.querySelectorAll('.tr-tile[data-src="rack"]').forEach(btn => {
      btn.addEventListener('pointerdown', (e) => {
        _onTilePointerDown(e, {
          source: 'rack',
          r: Number(btn.dataset.r),
          c: Number(btn.dataset.c),
          tileId: btn.dataset.tid
        });
      });
    });
    rackEl.querySelectorAll('.tr-rack-cell.is-empty').forEach(cell => {
      cell.addEventListener('click', () => {
        _onRackEmptyCellClick(Number(cell.dataset.r), Number(cell.dataset.c));
      });
    });
  }

  function _calcLiveInitialPoints() {
    let total = 0;
    for (const m of (_state.tableMelds || [])) {
      if (m.tiles.every(tid => _turnStartHandSet.has(tid))) {
        const res = _validateMeld(m.tiles, _state.allTilesMap, true);
        if (res.valid) total += res.points;
      }
    }
    return total;
  }

  function _renderActionControls() {
    const row = document.getElementById('tr-action-row');
    if (!row) return;
    const myTurn = _isMyTurn();
    const me = _getMyPlayer();

    const commitCheck = myTurn
      ? _validateTurnCommit(
          _state.turnStartMelds,
          [..._turnStartHandSet],
          _state.tableMelds,
          me ? me.hasMelded : false,
          _state.allTilesMap
        )
      : { ok: false };

    const hasUndo = myTurn && _undoStack.length > 0;
    let meterHtml = '';
    if (me && !me.hasMelded) {
      const pts = myTurn ? _calcLiveInitialPoints() : 0;
      meterHtml = `<span class="tr-score-meter ${pts >= INITIAL_MELD_MIN_POINTS ? 'is-ok' : ''} ${myTurn ? '' : 'is-dim'}" id="tr-score-meter">${pts}/${INITIAL_MELD_MIN_POINTS}</span>`;
    }

    row.innerHTML = `
      ${meterHtml}
      <button type="button" class="tr-act-btn is-util" id="btn-tr-undo" ${hasUndo ? '' : 'disabled'} title="되돌리기">
        <i class="fa-solid fa-rotate-left"></i>
      </button>
      <button type="button" class="tr-act-btn is-util" id="btn-tr-reset" ${hasUndo ? '' : 'disabled'} title="원복">
        <i class="fa-solid fa-arrows-rotate"></i>
      </button>
      <button type="button" class="tr-act-btn is-draw" id="btn-tr-draw-pass" ${myTurn ? '' : 'disabled'}>
        <i class="fa-solid fa-plus"></i> ${_state.deck.length > 0 ? '뽑기' : '패스'}
      </button>
      <button type="button" class="tr-act-btn is-commit" id="btn-tr-commit" ${(myTurn && commitCheck.ok) ? '' : 'disabled'}>
        <i class="fa-solid fa-check"></i> 완료
      </button>
    `;

    if (!myTurn) return;

    const bind = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', fn);
    };
    bind('btn-tr-undo', _undoLastMove);
    bind('btn-tr-reset', _resetTurnBoard);
    bind('btn-tr-draw-pass', () => {
      _cleanupPointerDrag();
      _tapSelected = null;
      _dispatchAction({ action: 'draw_pass' });
    });
    bind('btn-tr-commit', () => {
      const recheck = _validateTurnCommit(
        _state.turnStartMelds,
        [..._turnStartHandSet],
        _state.tableMelds,
        me ? me.hasMelded : false,
        _state.allTilesMap
      );
      if (!recheck.ok) {
        if (window.Sound && typeof Sound.playTileInvalid === 'function') Sound.playTileInvalid();
        _pulseScoreMeter();
        return;
      }
      _dispatchAction({ action: 'commit_turn', tableMelds: recheck.normalizedMelds });
    });
  }

  function _updateTurnHud() {
    const turnLabel = document.getElementById('tr-turn-label');
    const turnText = document.getElementById('tr-turn-text');
    const deckPill = document.getElementById('tr-deck-pill');

    const curPlayer = _state.players[_state.currentTurnIdx];
    const isMine = curPlayer && String(curPlayer.id) === _myId;

    if (deckPill) {
      deckPill.textContent = `타일 ${_state.deck.length}`;
    }

    if (!turnText) return;
    if (_state.phase === 'gameover') {
      if (turnLabel) turnLabel.className = 'turn-label';
      const w = _state.players.find(p => String(p.id) === String(_state.winnerId));
      turnText.textContent = w ? `${w.name} 승리` : '종료';
      return;
    }

    if (!curPlayer) return;
    if (turnLabel) turnLabel.className = 'turn-label ' + (isMine ? 'my-turn' : 'opp-turn');
    turnText.textContent = isMine ? `내 턴 (${_turnTimeLeft}초)` : `${curPlayer.name} (${_turnTimeLeft}초)`;
  }

  function _dispatchAction(payload) {
    if (_isHost) {
      _handleAction(payload, _myId);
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
     9. P2P 메시지 & 실시간 라이브 릴레이 & 중도 이탈 처리
     ═══════════════════════════════════════════════════════════════════ */
  function _onP2PMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;

    if (data.type === 'tilerummy_action') {
      if (_isHost && data.payload) {
        _handleAction(data.payload, data.playerId || senderId);
      }
      return;
    }

    if (data.type === 'tilerummy_live') {
      const curPlayer = _state.players[_state.currentTurnIdx];
      const actor = String(data.actorId || senderId || '');
      if (!curPlayer || String(curPlayer.id) !== actor) return;

      if (actor !== _myId && data.tableMelds) {
        _state.tableMelds = _cloneMelds(data.tableMelds);
        if (data.movedTileIds && data.movedTileIds.length > 0) {
          _markRecentMoved(data.movedTileIds);
        }
        if (window.Sound) {
          if (data.sfx === 'group_pickup' && typeof Sound.playTileGroupPickup === 'function') Sound.playTileGroupPickup(true);
          else if (data.sfx === 'pickup' && typeof Sound.playTilePickup === 'function') Sound.playTilePickup(true);
          else if (data.sfx === 'reset' && typeof Sound.playTileReset === 'function') Sound.playTileReset();
          else if (typeof Sound.playTileDrop === 'function') Sound.playTileDrop((data.movedTileIds || []).length || 1, true);
        }
        _renderTableFelt();
        _renderPlayersBar();
      }
      if (_isHost && actor !== _myId && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
        P2P.send({
          type: 'tilerummy_live',
          actorId: actor,
          tableMelds: _cloneMelds(_state.tableMelds),
          movedTileIds: data.movedTileIds || [],
          sfx: data.sfx || 'drop'
        });
      }
      return;
    }

    if (data.type === 'tilerummy_hover') {
      const curPlayer = _state.players[_state.currentTurnIdx];
      const actor = String(data.actorId || senderId || '');
      if (!curPlayer || String(curPlayer.id) !== actor) return;

      if (actor !== _myId) {
        const hadHover = !!_remoteHover;
        const nextHover = (data.tiles && data.tiles.length > 0 && data.preview)
          ? { actorId: actor, tiles: [...data.tiles], preview: data.preview }
          : null;
        if (nextHover && hadHover) {
          const now = Date.now();
          if (now - _lastHoverSoundTs >= 75 && window.Sound && typeof Sound.playTileSlide === 'function') {
            _lastHoverSoundTs = now;
            Sound.playTileSlide(true);
          }
        }
        _remoteHover = nextHover;
        _renderTableFelt();
      }
      if (_isHost && actor !== _myId && typeof P2P !== 'undefined' && typeof P2P.send === 'function') {
        P2P.send({
          type: 'tilerummy_hover',
          actorId: actor,
          tiles: data.tiles || null,
          preview: data.preview || null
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
    _state.players[idx].eliminated = true;

    if (_isHost) {
      const alive = _state.players.filter(p => !p.eliminated);
      if (alive.length <= 1) {
        _finishGame(alive[0]);
        return;
      }
      if (idx === _state.currentTurnIdx) {
        clearInterval(_turnTimer);
        clearTimeout(_botTimer);
        _state.tableMelds = _cloneMelds(_state.turnStartMelds);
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
    removePlayer
  };
})();

if (typeof window !== 'undefined') {
  window.TileRummyGame = TileRummyGame;
}
