/**
 * yacht.js - 요트 다이스 (Yacht Dice)
 * - 2~4인 실시간 WebRTC P2P 완전 멀티플레이어 보드게임 & 관전자 실시간 동기화
 * - 수납함(원목 슬롯)의 주사위는 정렬에서 완벽히 배제 (값, 상태, 슬롯 위치 불변)
 * - 트레이 위의 주사위만 60fps 텀블링 감속 착지 -> 450ms 텀 -> 125ms 간격 3D 회전 오름차순 정렬
 * - 수납함에서 주사위를 빼도 남아있는 주사위들의 슬롯 위치 불변 (빈 슬롯 유지)
 * - 턴 전환 시 무조건 1-2-3-4-5 전체 초기화 및 트레이 복귀
 * - 족보 알림(S-Straight 등) 1초 노출 후 자연스러운 페이드아웃
 * - 정통 픽셀/주사위 SVG 아이콘 완벽 재현 (Aces~Sixes 블랙 주사위 + 하단 족보 패턴)
 */
const YachtGame = (() => {
  'use strict';

  // 12개 족보 카테고리 정의 (정통 픽셀/다이스 SVG 아이콘 적용)
  const CATEGORIES = [
    { key: 'aces', name: 'Aces', section: 'upper', desc: '1의 눈 총합' },
    { key: 'deuces', name: 'Deuces', section: 'upper', desc: '2의 눈 총합' },
    { key: 'threes', name: 'Threes', section: 'upper', desc: '3의 눈 총합' },
    { key: 'fours', name: 'Fours', section: 'upper', desc: '4의 눈 총합' },
    { key: 'fives', name: 'Fives', section: 'upper', desc: '5의 눈 총합' },
    { key: 'sixes', name: 'Sixes', section: 'upper', desc: '6의 눈 총합' },
    { key: 'choice', name: 'Choice', section: 'lower', desc: '주사위 5개 눈의 총합' },
    { key: 'fourKind', name: '4 of a Kind', section: 'lower', desc: '동일한 눈이 4개 이상일 때 5개 눈의 총합' },
    { key: 'fullHouse', name: 'Full House', section: 'lower', desc: '동일한 눈 3개 + 2개 조합일 때 5개 눈의 총합' },
    { key: 'smallStraight', name: 'S. Straight', section: 'lower', desc: '4개 이상 연속된 숫자(1-2-3-4, 2-3-4-5, 3-4-5-6) 시 고정 15점' },
    { key: 'largeStraight', name: 'L. Straight', section: 'lower', desc: '5개 연속된 숫자(1-2-3-4-5, 2-3-4-5-6) 시 고정 30점' },
    { key: 'yacht', name: 'Yacht', section: 'lower', desc: '5개 주사위 눈이 모두 일치할 때 고정 50점!' }
  ];

  // 사진과 100% 동일한 블랙 주사위 및 픽셀 SVG 아이콘 생성기
  function _getCategoryIconSvg(catKey) {
    switch (catKey) {
      case 'aces':
        return `<svg class="cat-svg-icon" viewBox="0 0 20 20" width="20" height="20">
          <rect x="1.5" y="1.5" width="17" height="17" rx="3.5" fill="#111827"/>
          <circle cx="10" cy="10" r="2.2" fill="#ffffff"/>
        </svg>`;
      case 'deuces':
        return `<svg class="cat-svg-icon" viewBox="0 0 20 20" width="20" height="20">
          <rect x="1.5" y="1.5" width="17" height="17" rx="3.5" fill="#111827"/>
          <circle cx="6" cy="6" r="1.8" fill="#ffffff"/>
          <circle cx="14" cy="14" r="1.8" fill="#ffffff"/>
        </svg>`;
      case 'threes':
        return `<svg class="cat-svg-icon" viewBox="0 0 20 20" width="20" height="20">
          <rect x="1.5" y="1.5" width="17" height="17" rx="3.5" fill="#111827"/>
          <circle cx="5.5" cy="5.5" r="1.6" fill="#ffffff"/>
          <circle cx="10" cy="10" r="1.6" fill="#ffffff"/>
          <circle cx="14.5" cy="14.5" r="1.6" fill="#ffffff"/>
        </svg>`;
      case 'fours':
        return `<svg class="cat-svg-icon" viewBox="0 0 20 20" width="20" height="20">
          <rect x="1.5" y="1.5" width="17" height="17" rx="3.5" fill="#111827"/>
          <circle cx="6" cy="6" r="1.6" fill="#ffffff"/>
          <circle cx="14" cy="6" r="1.6" fill="#ffffff"/>
          <circle cx="6" cy="14" r="1.6" fill="#ffffff"/>
          <circle cx="14" cy="14" r="1.6" fill="#ffffff"/>
        </svg>`;
      case 'fives':
        return `<svg class="cat-svg-icon" viewBox="0 0 20 20" width="20" height="20">
          <rect x="1.5" y="1.5" width="17" height="17" rx="3.5" fill="#111827"/>
          <circle cx="5.5" cy="5.5" r="1.5" fill="#ffffff"/>
          <circle cx="14.5" cy="5.5" r="1.5" fill="#ffffff"/>
          <circle cx="10" cy="10" r="1.5" fill="#ffffff"/>
          <circle cx="5.5" cy="14.5" r="1.5" fill="#ffffff"/>
          <circle cx="14.5" cy="14.5" r="1.5" fill="#ffffff"/>
        </svg>`;
      case 'sixes':
        return `<svg class="cat-svg-icon" viewBox="0 0 20 20" width="20" height="20">
          <rect x="1.5" y="1.5" width="17" height="17" rx="3.5" fill="#111827"/>
          <circle cx="6" cy="5.5" r="1.5" fill="#ffffff"/>
          <circle cx="14" cy="5.5" r="1.5" fill="#ffffff"/>
          <circle cx="6" cy="10" r="1.5" fill="#ffffff"/>
          <circle cx="14" cy="10" r="1.5" fill="#ffffff"/>
          <circle cx="6" cy="14.5" r="1.5" fill="#ffffff"/>
          <circle cx="14" cy="14.5" r="1.5" fill="#ffffff"/>
        </svg>`;
      case 'choice':
        return `<svg class="cat-svg-icon" viewBox="0 0 20 20" width="20" height="20">
          <rect x="3" y="3" width="3.6" height="3.6" rx="0.5" fill="#111827"/>
          <rect x="13.4" y="3" width="3.6" height="3.6" rx="0.5" fill="#111827"/>
          <rect x="8.2" y="8.2" width="3.6" height="3.6" rx="0.5" fill="#111827"/>
          <rect x="3" y="13.4" width="3.6" height="3.6" rx="0.5" fill="#111827"/>
          <rect x="13.4" y="13.4" width="3.6" height="3.6" rx="0.5" fill="#111827"/>
        </svg>`;
      case 'fourKind':
        return `<svg class="cat-svg-icon" viewBox="0 0 20 20" width="20" height="20">
          <rect x="4.5" y="4.5" width="4.2" height="4.2" rx="0.5" fill="#111827"/>
          <rect x="11.3" y="4.5" width="4.2" height="4.2" rx="0.5" fill="#111827"/>
          <rect x="4.5" y="11.3" width="4.2" height="4.2" rx="0.5" fill="#111827"/>
          <rect x="11.3" y="11.3" width="4.2" height="4.2" rx="0.5" fill="#111827"/>
        </svg>`;
      case 'fullHouse':
        return `<svg class="cat-svg-icon" viewBox="0 0 20 20" width="20" height="20">
          <rect x="5.5" y="4.2" width="3.6" height="3.6" rx="0.5" fill="#111827"/>
          <rect x="10.9" y="4.2" width="3.6" height="3.6" rx="0.5" fill="#111827"/>
          <rect x="2.5" y="11.8" width="3.6" height="3.6" rx="0.5" fill="#111827"/>
          <rect x="8.2" y="11.8" width="3.6" height="3.6" rx="0.5" fill="#111827"/>
          <rect x="13.9" y="11.8" width="3.6" height="3.6" rx="0.5" fill="#111827"/>
        </svg>`;
      case 'smallStraight':
        return `<svg class="cat-svg-icon" viewBox="0 0 20 20" width="20" height="20">
          <rect x="2.5" y="2.5" width="3.4" height="3.4" rx="0.5" fill="#111827"/>
          <rect x="6.5" y="6.5" width="3.4" height="3.4" rx="0.5" fill="#111827"/>
          <rect x="10.5" y="10.5" width="3.4" height="3.4" rx="0.5" fill="#111827"/>
          <rect x="14.5" y="14.5" width="3.4" height="3.4" rx="0.5" fill="#111827"/>
        </svg>`;
      case 'largeStraight':
        return `<svg class="cat-svg-icon" viewBox="0 0 20 20" width="20" height="20">
          <rect x="2.5" y="2.5" width="3.2" height="3.2" rx="0.5" fill="#111827"/>
          <rect x="5.5" y="7.5" width="3.2" height="3.2" rx="0.5" fill="#111827"/>
          <rect x="8.4" y="12.5" width="3.2" height="3.2" rx="0.5" fill="#111827"/>
          <rect x="11.3" y="7.5" width="3.2" height="3.2" rx="0.5" fill="#111827"/>
          <rect x="14.3" y="2.5" width="3.2" height="3.2" rx="0.5" fill="#111827"/>
        </svg>`;
      case 'yacht':
        return `<svg class="cat-svg-icon" viewBox="0 0 20 20" width="20" height="20">
          <rect x="2.5" y="2.5" width="3.5" height="3.5" rx="0.5" fill="#111827"/>
          <rect x="14" y="2.5" width="3.5" height="3.5" rx="0.5" fill="#111827"/>
          <rect x="8.25" y="8.25" width="3.5" height="3.5" rx="0.5" fill="#111827"/>
          <rect x="2.5" y="14" width="3.5" height="3.5" rx="0.5" fill="#111827"/>
          <rect x="14" y="14" width="3.5" height="3.5" rx="0.5" fill="#111827"/>
        </svg>`;
      default:
        return '';
    }
  }

  // 1~6 주사위 눈별 자연스러운 3D CSS 회전 각도 (X, Y)
  const FACE_ROTATIONS = {
    1: { x: 0,    y: 0 },
    2: { x: 0,    y: -90 },
    3: { x: -90,  y: 0 },
    4: { x: 90,   y: 0 },
    5: { x: 0,    y: 90 },
    6: { x: 0,    y: 180 }
  };

  let _container = null;
  let _onResult  = null;
  let _context   = null;
  let _rollEndHandler = null;

  let isHost     = false;
  let myId       = '';
  let players    = [];
  let currentTurnIdx = 0;
  let currentRound   = 1;
  const TOTAL_ROUNDS = 12;

  // 턴 상태
  let diceValues       = [1, 2, 3, 4, 5];
  let keptDice         = [false, false, false, false, false];
  let keeperSlotOfDie  = [null, null, null, null, null]; // 각 주사위가 위치한 원목 슬롯 번호 (0~4)
  let rollsLeft        = 3;
  let isRolling        = false;
  let isShaking        = false;
  let isGameOver       = false;
  let activeTooltipCat = null;
  let alignTimeoutIds  = [];
  let comboOverlayTimer = null;
  let comboFadeTimer   = null;
  let finishGameTimer  = null;

  // 🌟 3D 물리 무대 & 드래그 쉐이킹 상태
  let dice3D = null;
  let _shakeStartedAt = 0;
  let _autoQuickRollTimer = null;
  let _autoShakeAnimId = null;
  let _stillWatchTimer = null;
  let _hasMovedDuringHold = false;
  let _lastShakeSyncAt = 0;
  let _lastThrowMeta = { vx: 0, vz: 0 };
  let _canvasDragHandlers = null;
  let _onRapierReady = null;
  let animFrameId   = null;
  let diceRotAngles = [
    { x: 0, y: 0, z: 0, vx: 20, vy: 26, vz: 14 },
    { x: 0, y: 0, z: 0, vx: -24, vy: 22, vz: -16 },
    { x: 0, y: 0, z: 0, vx: 22, vy: -28, vz: 18 },
    { x: 0, y: 0, z: 0, vx: -20, vy: -24, vz: -16 },
    { x: 0, y: 0, z: 0, vx: 26, vy: 20, vz: 20 }
  ];

  // 점수표 데이터
  let scoreSheets = {};

  /* ═══════════════════════════════════════════════════════════════
     초기화 & DOM 렌더링
     ═══════════════════════════════════════════════════════════════ */
  function init(container, onResult, context) {
    _container = container;
    _onResult  = onResult;
    _context   = context || {};

    const isDev = !!(_context && _context.isDevMode);
    isHost  = isDev || !!(_context && _context.isHost) || (typeof P2P !== 'undefined' && P2P.isHost());
    myId    = String((_context && _context.myId) || (typeof P2P !== 'undefined' ? P2P.getMyId() : '') || '');
    players = (_context.players && _context.players.length > 0)
      ? [..._context.players]
      : [{ id: myId, name: _context.myNickname || '플레이어', isHost: true }];

    if (finishGameTimer) {
      clearTimeout(finishGameTimer);
      finishGameTimer = null;
    }

    currentTurnIdx = 0;
    currentRound   = 1;
    isGameOver     = false;
    activeTooltipCat = null;
    _clearAlignTimeouts();
    _hideComboOverlay();

    scoreSheets = {};
    players.forEach(p => {
      scoreSheets[p.id] = {};
      CATEGORIES.forEach(cat => {
        scoreSheets[p.id][cat.key] = null;
      });
    });

    // 3인 이상 플레이 시 와이드 모드 적용
    if (players.length >= 3) {
      const layout = document.querySelector('.game-main-layout');
      if (layout) layout.classList.add('yacht-wide-mode');
    }

    _resetTurnState();
    _buildLayout();
    P2P.onMessage(_onMessage);

    _updateTurnHeader();
    _renderScoreSheet();
    _updateDiceDisplay();

    // 외부 클릭 시 말풍선 닫기 & 단축키 바인딩
    document.addEventListener('click', _onDocumentClick);
    document.addEventListener('keydown', _onKeyDown);
  }

  function _onKeyDown(e) {
    if (isGameOver || !_isMyTurn()) return;
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
    if (e.code === 'Space') {
      if (rollsLeft > 0 && !isRolling && !isShaking) {
        e.preventDefault();
        _triggerQuickRollSequence();
      }
    } else if (/^[1-5]$/.test(e.key)) {
      if (rollsLeft < 3 && !isRolling && !isShaking) {
        _toggleKeep(parseInt(e.key, 10) - 1, true);
      }
    }
  }

  function _onDocumentClick(e) {
    if (!activeTooltipCat) return;
    if (e.target.closest('.cat-interactive') || e.target.closest('.cat-tooltip-bubble')) {
      return;
    }
    activeTooltipCat = null;
    _renderScoreSheet();
  }

  function _clearAlignTimeouts() {
    alignTimeoutIds.forEach(id => clearTimeout(id));
    alignTimeoutIds = [];
  }

  function _clearAutoRollTimers() {
    if (_autoQuickRollTimer) {
      clearTimeout(_autoQuickRollTimer);
      _autoQuickRollTimer = null;
    }
    if (_autoShakeAnimId) {
      cancelAnimationFrame(_autoShakeAnimId);
      _autoShakeAnimId = null;
    }
    if (_stillWatchTimer) {
      clearTimeout(_stillWatchTimer);
      _stillWatchTimer = null;
    }
  }

  function _cancelShakeToIdle(isLocal) {
    _clearAutoRollTimers();
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
    isShaking = false;
    _hasMovedDuringHold = false;
    _lastThrowMeta = { vx: 0, vz: 0 };
    const btn = document.getElementById('btn-roll-dice');
    if (btn) {
      btn.classList.remove('shaking');
      btn.classList.remove('holding');
    }
    if (dice3D) {
      if (rollsLeft < 3 && typeof dice3D.playRemotePour === 'function') {
        dice3D.playRemotePour(keptDice, diceValues, null, null, keeperSlotOfDie);
      } else {
        dice3D.setTurnStart(keptDice, diceValues, keeperSlotOfDie);
      }
    }
    if (isLocal && !_isDevMode()) {
      P2P.send({ type: 'YACHT_CANCEL_SHAKE' });
    }
  }

  function _resetTurnState() {
    _clearAlignTimeouts();
    _clearAutoRollTimers();
    _hideComboOverlay();
    diceValues      = [1, 2, 3, 4, 5];
    keptDice        = [false, false, false, false, false];
    keeperSlotOfDie = [null, null, null, null, null];
    rollsLeft       = 3;
    isRolling       = false;
    isShaking       = false;
    _lastThrowMeta  = { vx: 0, vz: 0 };
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
    // 기본 회전각도 리셋
    for (let i = 0; i < 5; i++) {
      const rot = FACE_ROTATIONS[i + 1];
      diceRotAngles[i].x = rot.x;
      diceRotAngles[i].y = rot.y;
      diceRotAngles[i].z = 0;
    }
    if (dice3D) {
      dice3D.setTurnStart(keptDice, diceValues, keeperSlotOfDie);
    }
  }

  function _buildLayout() {
    _container.innerHTML = `
      <div class="g T yacht" id="yacht-stage">
        <div class="in">
          <header class="hd">
            <h1>요트 다이스<span id="yh-round-meta">${Math.min(currentRound, TOTAL_ROUNDS)}라운드 / ${TOTAL_ROUNDS}</span></h1>
            <button type="button" data-gachi-act="rules">규칙</button>
            <button type="button" class="m" data-gachi-act="chat">채팅</button>
            <button type="button" data-gachi-act="exit">나가기</button>
          </header>
          <aside class="op yh-left-rail" id="yh-op-slot" aria-label="참가자 목록"></aside>
          <main class="md yh-classic-md">
            <div class="yh-classic-grid">
              <!-- 좌측: 크게 보이는 3D 주사위 트레이 (직접 잡고 흔들어 굴리기) -->
              <section class="yacht-board yh-classic-board">
                <div class="dice-tray-table" id="dice-tray-table">
                  <div class="dice-wood-shelf" id="dice-wood-shelf">
                    ${[0, 1, 2, 3, 4].map(i => `
                      <div class="wood-slot" id="wood-slot-${i}" data-index="${i}"></div>
                    `).join('')}
                  </div>

                  <div class="dice-felt-area" id="dice-felt-area">
                    <canvas class="yacht-3d-canvas" id="yacht-3d-canvas" aria-label="3D 주사위 트레이: 잡고 흔들어 굴리기"></canvas>
                    <div class="dice-rolling-row" id="dice-rolling-row">
                      ${[0, 1, 2, 3, 4].map(i => `
                        <div class="dice-slot in-tray" id="dice-slot-${i}" data-index="${i}">
                          <div class="dice-3d-wrap" id="dice-wrap-${i}">
                            <div class="dice-cube" id="dice-cube-${i}">
                              <span class="dice-core dice-core-x"></span>
                              <span class="dice-core dice-core-y"></span>
                              <span class="dice-core dice-core-z"></span>
                              <div class="face face-1"><span class="pip pip-c pip-red"></span></div>
                              <div class="face face-2"><span class="pip pip-tl"></span><span class="pip pip-br"></span></div>
                              <div class="face face-3"><span class="pip pip-tl"></span><span class="pip pip-c"></span><span class="pip pip-br"></span></div>
                              <div class="face face-4"><span class="pip pip-tl"></span><span class="pip pip-tr"></span><span class="pip pip-bl"></span><span class="pip pip-br"></span></div>
                              <div class="face face-5"><span class="pip pip-tl"></span><span class="pip pip-tr"></span><span class="pip pip-c"></span><span class="pip pip-bl"></span><span class="pip pip-br"></span></div>
                              <div class="face face-6"><span class="pip pip-tl"></span><span class="pip pip-tr"></span><span class="pip pip-ml"></span><span class="pip pip-mr"></span><span class="pip pip-bl"></span><span class="pip pip-br"></span></div>
                            </div>
                          </div>
                        </div>
                      `).join('')}
                    </div>

                    <div class="dice-combo-overlay hidden" id="dice-combo-overlay">
                      <div class="dice-combo-pill" id="dice-combo-pill"></div>
                    </div>
                  </div>
                </div>
              </section>

              <!-- 우측: 기존 영문 + SVG 아이콘 + 설명 팝업 점수표 -->
              <section class="yacht-scoresheet yh-classic-sheet">
                <div class="scoresheet-table-wrap">
                  <table class="scoresheet-table" id="scoresheet-table">
                    <thead>
                      <tr id="st-head-row">
                        <th class="col-category">Categories</th>
                        ${players.map(p => `
                          <th class="col-player ${_isHighlightedCol(p) ? 'my-col' : ''}" data-player="${p.id}">
                            <div class="th-player-name" title="${_escapeHtml(p.name)}">${_escapeHtml(p.name)}</div>
                          </th>
                        `).join('')}
                      </tr>
                    </thead>
                    <tbody id="st-body"></tbody>
                  </table>
                </div>
              </section>
            </div>
          </main>
          <footer class="ac yh-classic-ac">
            <div class="tt">
              <h2 id="yh-prompt-title">트레이를 잡고 흔들어 굴리세요</h2>
              <p id="yh-prompt-sub">남은 굴림 3회 · 항목을 누르면 설명이 떠요.</p>
            </div>
          </footer>
        </div>
      </div>
    `;

    const rootEl = document.getElementById('yacht-stage');
    if (window.GachiStage && rootEl) {
      window.GachiStage.bindHeaderActions(rootEl, {
        onRules: () => {
          window.GachiStage.openRulesModal(rootEl, {
            id: 'yacht-rules-modal',
            title: '요트 다이스 규칙',
            sections: [
              {
                heading: '진행',
                lines: [
                  '3D 주사위 트레이를 잡고 흔들어 주사위를 굴려요(최대 3번).',
                  '남길 주사위는 3D 주사위를 눌러 보관하고, 나머지만 다시 굴려요.'
                ]
              },
              {
                heading: '점수 설명',
                lines: ['오른쪽 점수표 항목(Aces~Yacht)을 누르면 규칙 설명 말풍선이 떠요.']
              },
              {
                heading: '보너스',
                lines: ['상단 6개 항목(Aces~Sixes) 합이 63점 이상이면 +35 Bonus를 얻어요.']
              }
            ]
          });
        }
      });
    }

    _initDice3DStage();
    _bindDiceSlotEvents();
    _bindDice3DEvents();
  }

  function _initDice3DStage() {
    if (dice3D) {
      dice3D.destroy();
      dice3D = null;
    }
    const canvas = document.getElementById('yacht-3d-canvas');
    const feltArea = document.getElementById('dice-felt-area');
    const trayTable = document.getElementById('dice-tray-table');
    if (canvas && typeof window !== 'undefined' && window.YachtDice3D) {
      dice3D = window.YachtDice3D.createStage(canvas);
    }
    if (dice3D && feltArea) {
      feltArea.classList.add('is-3d-active');
      if (trayTable) trayTable.classList.add('is-3d-active');
      dice3D.setTurnStart(keptDice, diceValues, keeperSlotOfDie);
      if (!_onRapierReady) {
        _onRapierReady = () => {
          if (dice3D && !isShaking && !isRolling && rollsLeft === 3) {
            dice3D.setTurnStart(keptDice, diceValues, keeperSlotOfDie);
          }
        };
        window.addEventListener('rapier-ready', _onRapierReady);
      }
    } else {
      if (feltArea) feltArea.classList.remove('is-3d-active');
      if (trayTable) trayTable.classList.remove('is-3d-active');
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     3D 주사위 렌더링 & 트레이/원목 슬롯 부드러운 이동 (원목 슬롯 고정 위치)
     ═══════════════════════════════════════════════════════════════ */
  function _bindDiceSlotEvents() {
    const table = document.getElementById('dice-tray-table');
    if (!table) return;

    table.addEventListener('click', (e) => {
      const slot = e.target.closest('.dice-slot');
      if (!slot) return;
      if (!_isMyTurn() || rollsLeft === 3 || isRolling || isShaking || isGameOver) return;
      const idx = parseInt(slot.dataset.index, 10);
      if (isNaN(idx)) return;
      _toggleKeep(idx, true);
    });
  }

  function _bindDice3DEvents() {
    const canvas = document.getElementById('yacht-3d-canvas');
    if (!canvas || !dice3D) return;

    // 3D 트레이 직접 잡고 흔들어 굴리기 + 멈춘 주사위 탭 보관 토글
    let isDragging = false;
    let pendingTapDie = null;
    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;
    let lastT = 0;
    let lastVx = 0;
    let lastVz = 0;
    let maxMoveDist = 0;

    const onPointerDown = (e) => {
      if (isGameOver || !_isMyTurn() || isRolling || isShaking) return;
      if (e.button !== undefined && e.button !== 0) return;

      const hitDie = (rollsLeft < 3) ? dice3D.pickShowcaseDie(e.clientX, e.clientY) : null;
      if (rollsLeft <= 0 && hitDie === null) return;

      if (e.cancelable) e.preventDefault();
      isDragging = true;
      pendingTapDie = hitDie;
      pointerId = e.pointerId;
      startX = lastX = e.clientX;
      startY = lastY = e.clientY;
      lastT = performance.now();
      lastVx = 0;
      lastVz = 0;
      maxMoveDist = 0;
      if (canvas.setPointerCapture && e.pointerId !== undefined) {
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      }
      if (rollsLeft > 0) canvas.style.cursor = 'grabbing';
    };

    const onPointerMove = (e) => {
      if (!isDragging) {
        if (!isGameOver && _isMyTurn() && !isRolling && !isShaking) {
          const hit = (rollsLeft < 3) ? dice3D.pickShowcaseDie(e.clientX, e.clientY) : null;
          canvas.style.cursor = (hit !== null) ? 'pointer' : (rollsLeft > 0 ? 'grab' : 'default');
        } else {
          canvas.style.cursor = 'default';
        }
        return;
      }
      if (pointerId !== null && e.pointerId !== undefined && e.pointerId !== pointerId) return;

      const now = performance.now();
      const dt = Math.max(0.008, (now - lastT) / 1000);
      const dist = Math.hypot(e.clientX - startX, e.clientY - startY);
      if (dist > maxMoveDist) maxMoveDist = dist;

      const rect = canvas.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const nx = Math.max(-1, Math.min(1, (e.clientX - cx) / Math.max(60, rect.width * 0.42)));
      const nz = Math.max(-1, Math.min(1, (e.clientY - cy) / Math.max(60, rect.height * 0.42)));
      const vx = Math.max(-18, Math.min(18, (e.clientX - lastX) / (rect.width * dt) * 6));
      const vz = Math.max(-18, Math.min(18, (e.clientY - lastY) / (rect.height * dt) * 6));

      lastX = e.clientX;
      lastY = e.clientY;
      lastT = now;
      lastVx = vx;
      lastVz = vz;

      if (rollsLeft > 0 && maxMoveDist >= 12) {
        if (!isShaking) {
          pendingTapDie = null;
          _startShaking(true, true);
          _updateRollsUI();
        }
        _hasMovedDuringHold = true;
        _lastThrowMeta = { vx: vx * 0.22, vz: vz * 0.22 + 1.4 };
        dice3D.setCupDragTarget(nx, nz, vx, vz);
        if (!_isDevMode() && now - _lastShakeSyncAt >= 65) {
          _lastShakeSyncAt = now;
          P2P.send({ type: 'YACHT_SHAKE_MOVE', nx, nz, vx, vz });
        }
      }
    };

    const onPointerUp = (e) => {
      if (!isDragging) return;
      if (pointerId !== null && e && e.pointerId !== undefined && e.pointerId !== pointerId) return;
      const tapped = pendingTapDie;
      const moved = maxMoveDist;
      const wasShaking = isShaking;
      isDragging = false;
      pendingTapDie = null;
      pointerId = null;
      canvas.style.cursor = 'grab';

      if (wasShaking) {
        _finishRoll(true, null, null, { vx: lastVx * 0.22, vz: lastVz * 0.22 + 1.4 });
        return;
      }
      if (!_isMyTurn() || isRolling || isGameOver) return;
      if (tapped !== null && moved < 12 && rollsLeft < 3) {
        _toggleKeep(tapped, true);
        return;
      }
      if (rollsLeft === 3 && moved < 12) {
        _triggerQuickRollSequence();
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    _canvasDragHandlers = { canvas, onPointerDown, onPointerMove, onPointerUp };
  }

  function _updateDiceDisplay(toggledIdx, isToKeeper) {
    const rollingRow = document.getElementById('dice-rolling-row');
    if (!rollingRow) return;

    const canClick = _isMyTurn() && rollsLeft < 3 && !isRolling && !isGameOver;

    // FLIP 애니메이션용 이동 전 위치 기록
    const prevRects = {};
    if (toggledIdx !== undefined && toggledIdx !== null) {
      for (let i = 0; i < 5; i++) {
        const el = document.getElementById(`dice-slot-${i}`);
        if (el) prevRects[i] = el.getBoundingClientRect();
      }
    }

    // 1. 클릭 가능 여부 및 각도 적용
    for (let i = 0; i < 5; i++) {
      const slotEl = document.getElementById(`dice-slot-${i}`);
      const cubeEl = document.getElementById(`dice-cube-${i}`);
      const val = diceValues[i] || (i + 1);

      if (slotEl) {
        if (canClick) slotEl.classList.add('clickable');
        else slotEl.classList.remove('clickable');
      }

      if (cubeEl && !isShaking) {
        const rot = FACE_ROTATIONS[val] || { x: 0, y: 0 };
        cubeEl.style.transform = `rotateX(${rot.x}deg) rotateY(${rot.y}deg) rotateZ(0deg)`;
      }
    }

    // 2. 트레이 주사위 배치 (unheld 주사위들을 rollingRow에 순서대로 배치하여 가운데 정렬 유지)
    for (let i = 0; i < 5; i++) {
      if (!keptDice[i]) {
        const slotEl = document.getElementById(`dice-slot-${i}`);
        if (slotEl) {
          slotEl.className = 'dice-slot in-tray' + (canClick ? ' clickable' : '');
          rollingRow.appendChild(slotEl);
        }
      }
    }

    // 3. 🌟 수납함 주사위 배치: 각 주사위의 고유 지정 슬롯(keeperSlotOfDie[i])에 배치!
    for (let slotIdx = 0; slotIdx < 5; slotIdx++) {
      const woodSlot = document.getElementById(`wood-slot-${slotIdx}`);
      if (!woodSlot) continue;

      const dieIdx = keeperSlotOfDie.indexOf(slotIdx);
      if (dieIdx !== -1 && keptDice[dieIdx]) {
        const slotEl = document.getElementById(`dice-slot-${dieIdx}`);
        if (slotEl) {
          slotEl.className = 'dice-slot in-keeper' + (canClick ? ' clickable' : '');
          woodSlot.appendChild(slotEl);
        }
        woodSlot.classList.add('has-die');
      } else {
        woodSlot.classList.remove('has-die');
      }
    }

    // 4. FLIP 실측 위치 보간: 주사위가 실제 트레이<->수납함 좌표로 부드럽게 비행
    if (toggledIdx !== undefined && toggledIdx !== null) {
      for (let i = 0; i < 5; i++) {
        const slotEl = document.getElementById(`dice-slot-${i}`);
        const prev = prevRects[i];
        if (!slotEl || !prev || typeof slotEl.animate !== 'function') continue;
        const next = slotEl.getBoundingClientRect();
        const dx = prev.left - next.left;
        const dy = prev.top - next.top;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          const isTarget = (i === toggledIdx);
          slotEl.animate(
            [
              { transform: `translate(${dx}px, ${dy}px) scale(${isTarget ? 1.08 : 1})` },
              { transform: 'translate(0px, 0px) scale(1)' }
            ],
            { duration: isTarget ? 240 : 190, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
        }
      }
    }
  }

  function _toggleKeep(idx, isLocal) {
    if (keptDice[idx]) {
      // 수납함 -> 트레이로 꺼내기
      keptDice[idx] = false;
      keeperSlotOfDie[idx] = null;
      _updateDiceDisplay(idx, false);
    } else {
      // 트레이 -> 수납함으로 넣기 (현재 비어있는 가장 왼쪽 슬롯 번호 찾아서 배정)
      const occupiedSlots = [];
      for (let i = 0; i < 5; i++) {
        if (keptDice[i] && keeperSlotOfDie[i] !== null) {
          occupiedSlots.push(keeperSlotOfDie[i]);
        }
      }
      const freeSlot = [0, 1, 2, 3, 4].find(s => !occupiedSlots.includes(s));
      keeperSlotOfDie[idx] = (freeSlot !== undefined) ? freeSlot : 0;
      keptDice[idx] = true;
      _updateDiceDisplay(idx, true);
    }

    _renderScoreSheet();
    if (dice3D) {
      dice3D.syncKeptState(keptDice, diceValues, rollsLeft, keeperSlotOfDie);
    }
    if (typeof Sound !== 'undefined' && Sound.playPop) Sound.playPop();

    if (isLocal && !_isDevMode()) {
      P2P.send({
        type: 'YACHT_TOGGLE_KEEP',
        idx: idx,
        kept: keptDice[idx],
        keptDice: [...keptDice],
        keeperSlotOfDie: [...keeperSlotOfDie]
      });
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     주사위 바구니 흔들기 & 3D 물리 쏟아짐 & 정렬 쇼케이스
     ═══════════════════════════════════════════════════════════════ */
  function _startAutoCupCircleShake(durationMs, onDone) {
    _clearAutoRollTimers();
    const startAt = performance.now();
    const stepCircle = (now) => {
      if (!isShaking || isGameOver) return;
      const t = (now - startAt) / 1000;
      const nx = Math.cos(t * 21) * 0.68;
      const nz = Math.sin(t * 17) * 0.52;
      const vx = -Math.sin(t * 21) * 10;
      const vz = Math.cos(t * 17) * 8;
      if (dice3D) {
        dice3D.setCupDragTarget(nx, nz, vx, vz);
      }
      _lastThrowMeta = { vx: vx * 0.2, vz: vz * 0.2 + 1.4 };
      if (!_isDevMode() && now - _lastShakeSyncAt >= 65) {
        _lastShakeSyncAt = now;
        P2P.send({ type: 'YACHT_SHAKE_MOVE', nx, nz, vx, vz });
      }
      _autoShakeAnimId = requestAnimationFrame(stepCircle);
    };
    _autoShakeAnimId = requestAnimationFrame(stepCircle);

    if (typeof onDone === 'function') {
      _autoQuickRollTimer = setTimeout(() => {
        _clearAutoRollTimers();
        onDone();
      }, durationMs);
    }
  }

  function _triggerQuickRollSequence() {
    if (!_isMyTurn() || rollsLeft <= 0 || isRolling || isShaking || isGameOver) return;
    const shakeMs = rollsLeft < 3 ? 500 : 360;
    _startShaking(true);
    _startAutoCupCircleShake(shakeMs, () => {
      if (isShaking && _isMyTurn()) {
        _finishRoll(true, null, null, { vx: (Math.random() - 0.5) * 2.0, vz: 1.8 });
      }
    });
  }

  function _bindRollButtonEvents() {
    const btn = document.getElementById('btn-roll-dice');
    if (!btn) return;
    let isButtonHolding = false;
    let activePointerId = null;
    let startX = 0;
    let startY = 0;
    let anchorX = 0;
    let anchorY = 0;
    let lastX = 0;
    let lastY = 0;
    let lastT = 0;
    let lastNx = 0;
    let lastNz = 0;
    let lastMoveAt = 0;
    let maxMoveDist = 0;
    let hasPointerMoved = false;

    const onStart = (e) => {
      if (!_isMyTurn() || rollsLeft <= 0 || isRolling || isShaking || isGameOver) return;
      if (e.button !== undefined && e.button !== 0) return;
      if (e.cancelable) e.preventDefault();

      isButtonHolding = true;
      activePointerId = (e.pointerId !== undefined) ? e.pointerId : null;
      startX = anchorX = lastX = e.clientX || 0;
      startY = anchorY = lastY = e.clientY || 0;
      lastT = lastMoveAt = performance.now();
      lastNx = 0;
      lastNz = 0;
      maxMoveDist = 0;
      hasPointerMoved = false;
      _hasMovedDuringHold = false;
      _lastThrowMeta = { vx: 0, vz: 0 };

      _clearAutoRollTimers();
      // 버튼만 누르고 가만히 있을 때는 바구니·주사위가 절대 움직이지 않고 대기 (움직일 때만 교반 시작)
      _startShaking(true, false);
    };

    const onMove = (e) => {
      if (!isButtonHolding || !isShaking) return;
      if (activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) return;

      const cx = e.clientX || 0;
      const cy = e.clientY || 0;
      const distFromStart = Math.hypot(cx - startX, cy - startY);
      const stepDist = Math.hypot(cx - lastX, cy - lastY);
      if (distFromStart > maxMoveDist) maxMoveDist = distFromStart;

      // 일정 거리(5px) 이상 실제로 움직여야만 흔들기 시작
      if (!hasPointerMoved) {
        if (distFromStart < 5) return;
        hasPointerMoved = true;
        _hasMovedDuringHold = true;
        anchorX = cx;
        anchorY = cy;
        lastX = cx;
        lastY = cy;
        lastT = performance.now() - 16;
        if (typeof Sound !== 'undefined' && Sound.playDing) Sound.playDing();
      } else if (stepDist < 0.8) {
        return;
      }

      btn.classList.add('shaking');

      const canvas = document.getElementById('yacht-3d-canvas');
      const rect = canvas ? canvas.getBoundingClientRect() : { width: 340, height: 320 };
      const spanX = Math.max(72, (rect.width || 340) * 0.34);
      const spanY = Math.max(60, (rect.height || 320) * 0.28);

      // 탄성 기준점 추종: 버튼에서 화면 위/좌/우 어디로 이동해 왔다갔다 해도 끝벽에 걸리지 않고 자연스럽게 반응
      let dx = cx - anchorX;
      let dy = cy - anchorY;
      if (dx > spanX) { anchorX = cx - spanX; dx = spanX; }
      else if (dx < -spanX) { anchorX = cx + spanX; dx = -spanX; }
      if (dy > spanY) { anchorY = cy - spanY; dy = spanY; }
      else if (dy < -spanY) { anchorY = cy + spanY; dy = -spanY; }

      const nx = Math.max(-1, Math.min(1, dx / spanX));
      const nz = Math.max(-1, Math.min(1, dy / spanY));
      lastNx = nx;
      lastNz = nz;

      const now = performance.now();
      const dtSec = Math.max(0.008, (now - lastT) / 1000);
      const vx = ((cx - lastX) / Math.max(100, rect.width || 340)) * 20 / dtSec;
      const vz = ((cy - lastY) / Math.max(100, rect.height || 320)) * 16 / dtSec;
      lastX = cx;
      lastY = cy;
      lastT = now;
      lastMoveAt = now;

      _lastThrowMeta = {
        vx: Math.max(-5, Math.min(5, vx * 0.24)),
        vz: Math.max(-4.5, Math.min(4.5, vz * 0.24 + 0.6))
      };

      if (dice3D) {
        dice3D.setCupDragTarget(nx, nz, vx, vz);
      }
      if (!_isDevMode() && now - _lastShakeSyncAt >= 50) {
        _lastShakeSyncAt = now;
        P2P.send({ type: 'YACHT_SHAKE_MOVE', nx, nz, vx, vz });
      }

      // 움직임을 멈추고 가만히 있으면 75ms 후 바구니·주사위도 즉시 정지
      if (_stillWatchTimer) clearTimeout(_stillWatchTimer);
      _stillWatchTimer = setTimeout(() => {
        _stillWatchTimer = null;
        if (!isButtonHolding || !isShaking) return;
        btn.classList.remove('shaking');
        if (dice3D) {
          dice3D.setCupDragTarget(lastNx, lastNz, 0, 0);
        }
        if (!_isDevMode()) P2P.send({ type: 'YACHT_SHAKE_MOVE', nx: lastNx, nz: lastNz, vx: 0, vz: 0 });
      }, 75);
    };

    const onEnd = (e) => {
      if (!isButtonHolding) return;
      if (activePointerId !== null && e && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
      isButtonHolding = false;
      activePointerId = null;
      if (_stillWatchTimer) {
        clearTimeout(_stillWatchTimer);
        _stillWatchTimer = null;
      }
      if (!isShaking || !_isMyTurn()) return;
      if (e && e.cancelable) e.preventDefault();

      const elapsed = performance.now() - _shakeStartedAt;
      if (hasPointerMoved) {
        _clearAutoRollTimers();
        const staleStop = (performance.now() - lastMoveAt) > 150;
        const meta = staleStop ? { vx: 0, vz: 1.4 } : _lastThrowMeta;
        _finishRoll(true, null, null, meta);
      } else if (elapsed < 280 && maxMoveDist < 10) {
        // 짧은 일반 클릭(탭)은 바로 자동 흔들기 후 쏟기 진행 (바구니 복귀 구간 고려)
        const baseMs = rollsLeft < 3 ? 480 : 340;
        const minMs = rollsLeft < 3 ? 240 : 180;
        btn.classList.add('shaking');
        _startAutoCupCircleShake(Math.max(minMs, baseMs - elapsed), () => {
          if (isShaking && _isMyTurn()) _finishRoll(true, null, null, _lastThrowMeta);
        });
      } else {
        // 움직이지 않고 오래 누르고 있다가 뗀 경우 굴림 소모 없이 대기 복귀
        _cancelShakeToIdle(true);
      }
    };

    _rollEndHandler = { btn, onStart, onMove, onEnd };
    btn.addEventListener('pointerdown', onStart);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  }

  function _startShaking(isLocal, isActivelyMoving = true) {
    if (isShaking || isRolling) return;
    isShaking = true;
    _shakeStartedAt = performance.now();
    _hasMovedDuringHold = !!isActivelyMoving;
    _clearAlignTimeouts();
    _hideComboOverlay();

    const btn = document.getElementById('btn-roll-dice');
    if (btn) {
      btn.classList.add('holding');
      if (isActivelyMoving) btn.classList.add('shaking');
      else btn.classList.remove('shaking');
    }
    if (isActivelyMoving && typeof Sound !== 'undefined' && Sound.playDing) Sound.playDing();

    if (dice3D) {
      dice3D.startShake(keptDice, diceValues, keeperSlotOfDie);
    }

    for (let i = 0; i < 5; i++) {
      if (keptDice[i]) continue;
      const cube = document.getElementById(`dice-cube-${i}`);
      if (cube) cube.style.transition = 'none';
    }

    if (!dice3D) {
      // 2D/CSS 폴백 (WebGL 미지원 환경) — 실제로 움직일 때만 2D 텀블링
      let lastTimestamp = performance.now();
      const tumbleLoop = (now) => {
        if (!isShaking) return;
        const dt = Math.min(32, now - lastTimestamp) / 16.67;
        lastTimestamp = now;

        if (_hasMovedDuringHold) {
          for (let i = 0; i < 5; i++) {
            if (keptDice[i]) continue;
            const d = diceRotAngles[i];
            d.x = (d.x + d.vx * dt) % 360;
            d.y = (d.y + d.vy * dt) % 360;
            d.z = (d.z + d.vz * dt) % 360;

            const cube = document.getElementById(`dice-cube-${i}`);
            if (cube) {
              cube.style.transform = `rotateX(${d.x}deg) rotateY(${d.y}deg) rotateZ(${d.z}deg)`;
            }
          }
        }
        animFrameId = requestAnimationFrame(tumbleLoop);
      };
      animFrameId = requestAnimationFrame(tumbleLoop);
    }

    if (isLocal && !_isDevMode()) {
      P2P.send({ type: 'YACHT_START_SHAKE' });
    }
  }

  function _getNearestTargetAngle(currentAngle, targetAngle) {
    const diff = ((targetAngle - currentAngle) % 360 + 540) % 360 - 180;
    return currentAngle + diff;
  }

  function _rollFairDie1to6() {
    if (typeof YachtDice3D !== 'undefined' && typeof YachtDice3D.rollFairDie1to6 === 'function') {
      return YachtDice3D.rollFairDie1to6();
    }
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

  function _finishRoll(isLocal, forcedValues, forcedRollsLeft, payloadData) {
    _clearAutoRollTimers();
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
    isShaking = false;
    isRolling = true;

    const btn = document.getElementById('btn-roll-dice');
    if (btn) {
      btn.classList.remove('shaking');
      btn.classList.remove('holding');
    }

    if (typeof forcedRollsLeft === 'number') {
      rollsLeft = forcedRollsLeft;
    } else {
      rollsLeft = Math.max(0, rollsLeft - 1);
    }
    _updateRollsUI();

    const unheldIndices = [];
    for (let i = 0; i < 5; i++) {
      if (!keptDice[i]) unheldIndices.push(i);
    }

    const completeRollUI = () => {
      if (isGameOver) return;
      isRolling = false;
      _updateDiceDisplay();
      _updateRollsUI();
      _renderScoreSheet();

      const combo = _detectSpecialCombo(diceValues);
      if (combo) {
        _showComboOverlay(combo);
      }
    };

    if (dice3D) {
      if (isLocal) {
        const throwVx = (payloadData && typeof payloadData.vx === 'number') ? payloadData.vx : 0;
        const throwVz = (payloadData && typeof payloadData.vz === 'number') ? payloadData.vz : 2.2;
        const simRes = dice3D.releaseAndSimulatePour(keptDice, throwVx, throwVz, completeRollUI, keeperSlotOfDie);

        const nextVals = [...diceValues];
        unheldIndices.forEach((dieIdx) => {
          if (simRes.settledMap && typeof simRes.settledMap[dieIdx] === 'number') {
            nextVals[dieIdx] = simRes.settledMap[dieIdx];
          } else {
            nextVals[dieIdx] = _rollFairDie1to6();
          }
        });
        diceValues = nextVals;

        if (!_isDevMode()) {
          P2P.send({
            type: 'YACHT_ROLL_RESULT',
            diceValues: diceValues,
            keptDice: keptDice,
            keeperSlotOfDie: keeperSlotOfDie,
            rollsLeft: rollsLeft,
            pourFrames: simRes.pourFrames,
            impactEvents: simRes.impactEvents,
            pourDir: simRes.pourDir
          });
        }
      } else {
        const rawValues = [...diceValues];
        if (forcedValues) {
          unheldIndices.forEach((dieIdx) => {
            if (forcedValues[dieIdx]) rawValues[dieIdx] = forcedValues[dieIdx];
          });
        }
        diceValues = rawValues;
        dice3D.playRemotePour(keptDice, diceValues, payloadData || {}, completeRollUI, keeperSlotOfDie);
      }
      return;
    }

    // ── 2D/CSS 폴백 (WebGL 미지원 환경) ──
    const rawValues = [...diceValues];
    if (forcedValues) {
      unheldIndices.forEach((dieIdx) => {
        if (forcedValues[dieIdx]) rawValues[dieIdx] = forcedValues[dieIdx];
      });
    } else {
      const rolled = unheldIndices.map(() => _rollFairDie1to6()).sort((a, b) => a - b);
      unheldIndices.forEach((dieIdx, step) => {
        rawValues[dieIdx] = rolled[step];
      });
    }
    diceValues = rawValues;

    if (isLocal && !_isDevMode()) {
      P2P.send({
        type: 'YACHT_ROLL_RESULT',
        diceValues: diceValues,
        keptDice: keptDice,
        keeperSlotOfDie: keeperSlotOfDie,
        rollsLeft: rollsLeft
      });
    }

    if (typeof Sound !== 'undefined' && Sound.playStart) Sound.playStart();

    _clearAlignTimeouts();
    unheldIndices.forEach((dieIdx, step) => {
      const landStepTimer = setTimeout(() => {
        const cube = document.getElementById(`dice-cube-${dieIdx}`);
        const slot = document.getElementById(`dice-slot-${dieIdx}`);
        const val = diceValues[dieIdx] || 1;
        const rot = FACE_ROTATIONS[val] || { x: 0, y: 0 };
        const d = diceRotAngles[dieIdx];

        if (cube) {
          cube.style.transition = 'transform 0.36s cubic-bezier(0.22, 1, 0.36, 1)';
          const targetX = _getNearestTargetAngle(d.x, rot.x);
          const targetY = _getNearestTargetAngle(d.y, rot.y);
          const targetZ = _getNearestTargetAngle(d.z, 0);

          cube.style.transform = `rotateX(${targetX}deg) rotateY(${targetY}deg) rotateZ(${targetZ}deg)`;
          d.x = targetX;
          d.y = targetY;
          d.z = 0;
        }
        if (slot) {
          slot.classList.add('align-pop');
          setTimeout(() => slot && slot.classList.remove('align-pop'), 240);
        }
        if (typeof Sound !== 'undefined' && Sound.playDiceAlign) {
          Sound.playDiceAlign(step);
        }
      }, step * 55);
      alignTimeoutIds.push(landStepTimer);
    });

    const totalLandMs = unheldIndices.length * 55 + 370;
    const finishTimer = setTimeout(completeRollUI, totalLandMs);
    alignTimeoutIds.push(finishTimer);
  }

  /* ═══════════════════════════════════════════════════════════════
     족보 감지 (S-Straight, 4 of a Kind 등) & 자연스러운 페이드아웃 오버레이
     ═══════════════════════════════════════════════════════════════ */
  function _detectSpecialCombo(dice) {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    dice.forEach(v => counts[v]++);

    const curPlayer = players[currentTurnIdx];
    const sheet = (curPlayer && scoreSheets[curPlayer.id]) ? scoreSheets[curPlayer.id] : {};

    // 1. Yacht (현재 턴인 플레이어가 아직 요트 점수를 안 냈을 때만 알림)
    if (counts.includes(5) && sheet['yacht'] === null) {
      return { name: 'Yacht', isYacht: true };
    }

    // 2. Large Straight
    const l1 = counts[1] && counts[2] && counts[3] && counts[4] && counts[5];
    const l2 = counts[2] && counts[3] && counts[4] && counts[5] && counts[6];
    if ((l1 || l2) && sheet['largeStraight'] === null) {
      return { name: 'L-Straight', isYacht: false };
    }

    // 3. Small Straight
    const s1 = counts[1] && counts[2] && counts[3] && counts[4];
    const s2 = counts[2] && counts[3] && counts[4] && counts[5];
    const s3 = counts[3] && counts[4] && counts[5] && counts[6];
    if ((s1 || s2 || s3) && sheet['smallStraight'] === null) {
      return { name: 'S-Straight', isYacht: false };
    }

    // 4. Full House
    const has3 = counts.includes(3), has2 = counts.includes(2);
    if (has3 && has2 && sheet['fullHouse'] === null) {
      return { name: 'Full House', isYacht: false };
    }

    // 5. 4 of a Kind
    if (counts.some(c => c >= 4) && sheet['fourKind'] === null) {
      return { name: '4 of a Kind', isYacht: false };
    }

    return null;
  }

  function _showComboOverlay(combo) {
    _hideComboOverlay();
    if (!combo) return;

    const overlay = document.getElementById('dice-combo-overlay');
    const pill = document.getElementById('dice-combo-pill');
    if (!overlay || !pill) return;

    pill.className = 'dice-combo-pill' + (combo.isYacht ? ' is-yacht' : '');
    pill.textContent = combo.name;

    overlay.className = 'dice-combo-overlay';

    if (typeof Sound !== 'undefined' && Sound.playComboAnnouncement) {
      Sound.playComboAnnouncement(combo.isYacht);
    }

    // 🌟 화면에 떠 있는 시간을 1초로 단축 + 0.65초 뒤 부드럽고 자연스러운 페이드아웃 시작
    comboFadeTimer = setTimeout(() => {
      overlay.classList.add('fade-out');
    }, 650);

    comboOverlayTimer = setTimeout(() => {
      overlay.classList.add('hidden');
      overlay.classList.remove('fade-out');
    }, 1050);
  }

  function _hideComboOverlay() {
    if (comboFadeTimer) { clearTimeout(comboFadeTimer); comboFadeTimer = null; }
    if (comboOverlayTimer) { clearTimeout(comboOverlayTimer); comboOverlayTimer = null; }
    const overlay = document.getElementById('dice-combo-overlay');
    if (overlay) {
      overlay.className = 'dice-combo-overlay hidden';
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     족보 점수 계산 & 점수표 렌더링
     ═══════════════════════════════════════════════════════════════ */
  function _calculateCategoryScore(catKey, dice) {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    let sum = 0;
    dice.forEach(v => {
      counts[v]++;
      sum += v;
    });

    switch (catKey) {
      case 'aces':   return counts[1] * 1;
      case 'deuces': return counts[2] * 2;
      case 'threes': return counts[3] * 3;
      case 'fours':  return counts[4] * 4;
      case 'fives':  return counts[5] * 5;
      case 'sixes':  return counts[6] * 6;
      case 'choice': return sum;
      case 'fourKind':
        return counts.some(c => c >= 4) ? sum : 0;
      case 'fullHouse':
        const has3 = counts.includes(3), has2 = counts.includes(2), has5 = counts.includes(5);
        return (has3 && has2) || has5 ? sum : 0;
      case 'smallStraight':
        const s1 = counts[1] && counts[2] && counts[3] && counts[4];
        const s2 = counts[2] && counts[3] && counts[4] && counts[5];
        const s3 = counts[3] && counts[4] && counts[5] && counts[6];
        return (s1 || s2 || s3) ? 15 : 0;
      case 'largeStraight':
        const l1 = counts[1] && counts[2] && counts[3] && counts[4] && counts[5];
        const l2 = counts[2] && counts[3] && counts[4] && counts[5] && counts[6];
        return (l1 || l2) ? 30 : 0;
      case 'yacht':
        return counts.includes(5) ? 50 : 0;
      default:
        return 0;
    }
  }

  function _calculateUpperSubtotal(playerId) {
    const sheet = scoreSheets[playerId] || {};
    let subtotal = 0;
    ['aces', 'deuces', 'threes', 'fours', 'fives', 'sixes'].forEach(k => {
      if (typeof sheet[k] === 'number') subtotal += sheet[k];
    });
    return subtotal;
  }

  function _calculateTotalScore(playerId) {
    const sheet = scoreSheets[playerId] || {};
    let total = 0;
    CATEGORIES.forEach(cat => {
      if (typeof sheet[cat.key] === 'number') total += sheet[cat.key];
    });
    const upperSub = _calculateUpperSubtotal(playerId);
    if (upperSub >= 63) total += 35;
    return total;
  }

  function _renderScoreSheet() {
    const tbody = document.getElementById('st-body');
    if (!tbody) return;

    const headCells = _container.querySelectorAll('#st-head-row .col-player');
    headCells.forEach((th, idx) => {
      th.classList.toggle('my-col', _isHighlightedCol(players[idx]));
    });

    let html = '';

    // 1. 상단 6개 항목 (Aces ~ Sixes)
    CATEGORIES.filter(c => c.section === 'upper').forEach(cat => {
      html += _renderCategoryRow(cat);
    });

    // 2. 상단 소계 (Subtotal 행)
    const isSubTooltipOpen = (activeTooltipCat === 'subtotal');
    html += `
      <tr class="row-subtotal">
        <td class="cat-cell cat-interactive" data-cat="subtotal">
          <div class="cat-cell-inner">
            <strong class="cat-name">Subtotal</strong>
            ${isSubTooltipOpen ? `
              <div class="cat-tooltip-bubble" id="tooltip-subtotal">
                <div class="tooltip-header">
                  <strong>Subtotal</strong>
                  <span class="tooltip-close" data-cat="subtotal">&times;</span>
                </div>
                <div class="tooltip-body">상단 6개 항목(Aces ~ Sixes) 점수의 총합입니다. (63점 이상 시 +35점 보너스 획득)</div>
              </div>
            ` : ''}
          </div>
        </td>
        ${players.map(p => {
          const sub = _calculateUpperSubtotal(p.id);
          const hasBonus = sub >= 63;
          return `
            <td class="score-cell subtotal-cell ${_isHighlightedCol(p) ? 'my-col' : ''}">
              <div class="subtotal-val ${hasBonus ? 'bonus-achieved' : ''}">${sub} / 63</div>
            </td>
          `;
        }).join('')}
      </tr>
    `;

    // 3. +35 보너스 (별개 행)
    const isBonusTooltipOpen = (activeTooltipCat === 'bonus');
    html += `
      <tr class="row-bonus">
        <td class="cat-cell cat-interactive" data-cat="bonus">
          <div class="cat-cell-inner">
            <strong class="cat-name">+35 Bonus</strong>
            ${isBonusTooltipOpen ? `
              <div class="cat-tooltip-bubble" id="tooltip-bonus">
                <div class="tooltip-header">
                  <strong>+35 Bonus</strong>
                  <span class="tooltip-close" data-cat="bonus">&times;</span>
                </div>
                <div class="tooltip-body">상단 항목의 총합이 63점 이상일 경우, 보너스로 35점이 추가 부여됩니다.</div>
              </div>
            ` : ''}
          </div>
        </td>
        ${players.map(p => {
          const sub = _calculateUpperSubtotal(p.id);
          const hasBonus = sub >= 63;
          return `
            <td class="score-cell bonus-cell ${_isHighlightedCol(p) ? 'my-col' : ''}">
              ${hasBonus ? '<span class="bonus-val-small">35</span>' : '<span class="bonus-val-empty">-</span>'}
            </td>
          `;
        }).join('')}
      </tr>
    `;

    // 4. 하단 6개 항목 (Choice ~ Yacht)
    CATEGORIES.filter(c => c.section === 'lower').forEach(cat => {
      html += _renderCategoryRow(cat);
    });

    // 5. 최종 총점 (Total)
    html += `
      <tr class="row-total">
        <td class="cat-cell">
          <div class="cat-cell-inner">
            <strong class="cat-name">Total</strong>
          </div>
        </td>
        ${players.map(p => `
          <td class="score-cell total-cell ${_isHighlightedCol(p) ? 'my-col' : ''}">
            <strong>${_calculateTotalScore(p.id)}점</strong>
          </td>
        `).join('')}
      </tr>
    `;

    tbody.innerHTML = html;
    _renderPlayersRail();
    _bindCategoryTooltipEvents();
    _bindScoreCellEvents();
  }

  function _renderCategoryRow(cat) {
    const isTooltipOpen = (activeTooltipCat === cat.key);
    const iconSvg = _getCategoryIconSvg(cat.key);

    return `
      <tr class="row-category" data-cat="${cat.key}">
        <!-- 🌟 카테고리 셀: 사진과 100% 동일한 픽셀/다이스 SVG 아이콘 + 괄호 없이 깔끔 1줄 표시 -->
        <td class="cat-cell cat-interactive" data-cat="${cat.key}">
          <div class="cat-cell-inner">
            ${iconSvg}
            <strong class="cat-name">${cat.name}</strong>
            ${isTooltipOpen ? `
              <div class="cat-tooltip-bubble" id="tooltip-${cat.key}">
                <div class="tooltip-header">
                  <strong>${cat.name}</strong>
                  <span class="tooltip-close" data-cat="${cat.key}">&times;</span>
                </div>
                <div class="tooltip-body">${cat.desc}</div>
              </div>
            ` : ''}
          </div>
        </td>
        ${players.map(p => {
          const isDev = !!(_context && _context.isDevMode);
          const isTurnPlayer = (String(p.id) === String(players[currentTurnIdx]?.id));
          const isMe = isDev ? isTurnPlayer : (String(p.id) === String(myId));
          const confirmedVal = scoreSheets[p.id][cat.key];
          const isConfirmed = (typeof confirmedVal === 'number');

          // 내 턴 또는 상대방 턴 실시간 예상 점수 프리뷰
          let previewVal = null;
          if (isTurnPlayer && !isConfirmed && rollsLeft < 3 && !isRolling && !isShaking && !isGameOver) {
            previewVal = _calculateCategoryScore(cat.key, diceValues);
          }

          let content = '';
          let cellClass = 'score-cell';
          if (isMe) cellClass += ' my-col';

          if (isConfirmed) {
            cellClass += ' confirmed';
            content = `<span class="score-val confirmed">${confirmedVal}</span>`;
          } else if (previewVal !== null) {
            if (isMe || (isDev && isTurnPlayer)) {
              cellClass += ' preview-active clickable';
              content = `<span class="score-val preview my-preview">${previewVal}</span>`;
            } else {
              cellClass += ' opp-preview-cell';
              content = `<span class="score-val preview opp-preview">${previewVal}</span>`;
            }
          } else {
            content = `<span class="score-val empty">-</span>`;
          }

          return `
            <td class="${cellClass}" data-player="${p.id}" data-cat="${cat.key}">
              ${content}
            </td>
          `;
        }).join('')}
      </tr>
    `;
  }

  function _bindCategoryTooltipEvents() {
    _container.querySelectorAll('.cat-interactive').forEach(cell => {
      cell.addEventListener('click', (e) => {
        if (e.target.closest('.tooltip-close')) {
          e.stopPropagation();
          activeTooltipCat = null;
          _renderScoreSheet();
          return;
        }
        if (e.target.closest('.cat-tooltip-bubble')) {
          return;
        }
        const catKey = cell.dataset.cat;
        activeTooltipCat = (activeTooltipCat === catKey) ? null : catKey;
        _renderScoreSheet();
      });
    });
  }

  function _bindScoreCellEvents() {
    if (!_isMyTurn() || rollsLeft === 3 || isRolling || isShaking || isGameOver) return;

    _container.querySelectorAll('.score-cell.clickable').forEach(cell => {
      cell.addEventListener('click', () => {
        if (isGameOver || !_isMyTurn() || rollsLeft === 3 || isRolling || isShaking) return;
        const curPlayer = players[currentTurnIdx];
        if (!curPlayer || String(cell.dataset.player) !== String(curPlayer.id)) return;
        const catKey = cell.dataset.cat;
        if (!catKey || !scoreSheets[curPlayer.id] || scoreSheets[curPlayer.id][catKey] !== null) return;
        _confirmScore(catKey, true);
      });
    });
  }

  function _confirmScore(catKey, isLocal) {
    if (isGameOver) return;
    const curPlayer = players[currentTurnIdx];
    if (!curPlayer || !scoreSheets[curPlayer.id] || scoreSheets[curPlayer.id][catKey] !== null) return;

    const score = _calculateCategoryScore(catKey, diceValues);
    scoreSheets[curPlayer.id][catKey] = score;

    if (typeof Sound !== 'undefined' && Sound.playWordSubmit) Sound.playWordSubmit();

    const nextTurn = (currentTurnIdx + 1) % players.length;
    const nextRound = (nextTurn === 0) ? (currentRound + 1) : currentRound;

    if (isLocal && !_isDevMode()) {
      P2P.send({
        type: 'YACHT_CONFIRM_SCORE',
        catKey: catKey,
        score: score,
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
      if (typeof forcedRound === 'number') {
        currentRound = forcedRound;
      }
    } else {
      currentTurnIdx = (currentTurnIdx + 1) % players.length;
      if (currentTurnIdx === 0) currentRound++;
    }

    if (currentRound > TOTAL_ROUNDS) {
      _finishGame();
      return;
    }

    _resetTurnState();
    _updateTurnHeader();
    _updateDiceDisplay();
    _renderScoreSheet();
  }

  function _finishGame() {
    if (isGameOver) return;
    isGameOver = true;
    _clearAlignTimeouts();
    _clearAutoRollTimers();
    _updateRollsUI();
    _updateDiceDisplay();
    _renderScoreSheet();

    const leaderboard = players.map(p => ({
      id: p.id,
      name: p.name,
      score: _calculateTotalScore(p.id)
    })).sort((a, b) => b.score - a.score);

    const winner = leaderboard[0];
    const iWon = !!(winner && String(winner.id) === String(myId));

    if (typeof Sound !== 'undefined') {
      if (iWon && Sound.playWin) Sound.playWin();
      else if (Sound.playLose) Sound.playLose();
    }

    if (finishGameTimer) clearTimeout(finishGameTimer);
    finishGameTimer = setTimeout(() => {
      finishGameTimer = null;
      if (_onResult) _onResult(iWon, null, leaderboard);
    }, 1500);
  }

  function _renderPlayersRail() {
    const rail = document.getElementById('yh-op-slot');
    if (!rail || !window.GachiStage) return;
    const curPlayer = players[currentTurnIdx];
    const isDev = _isDevMode();
    rail.innerHTML = players.map((p) => {
      const isTurn = !isGameOver && curPlayer && String(curPlayer.id) === String(p.id);
      const isMe = !isDev && String(p.id) === String(myId);
      const subText = isTurn ? `굴림 ${rollsLeft}회 남음` : '총점';
      return window.GachiStage.renderPlayerStrip({
        player: p,
        nameOverride: isMe ? '나' : undefined,
        subText,
        bigHtml: String(_calculateTotalScore(p.id)),
        isTurn
      });
    }).join('');
  }

  function _updateRollsUI() {
    _renderPlayersRail();

    const titleEl = document.getElementById('yh-prompt-title');
    const subEl = document.getElementById('yh-prompt-sub');
    if (!titleEl || !subEl) return;

    const curPlayer = players[currentTurnIdx];
    const isSpectator = _isSpectator();
    const isMine = _isMyTurn();

    const countBadge = `<span class="yh-left-badge rolls-${rollsLeft}">남은 횟수 ${rollsLeft}회</span>`;
    if (isGameOver) {
      const top = [...players].sort((a, b) => _calculateTotalScore(b.id) - _calculateTotalScore(a.id))[0];
      titleEl.textContent = top ? `${top.name} 승리!` : '경기가 끝났어요';
      subEl.textContent = '잠시 후 결과 화면으로 넘어가요.';
    } else if (isSpectator) {
      titleEl.textContent = `${curPlayer ? curPlayer.name : '플레이어'} 차례예요`;
      subEl.innerHTML = `${countBadge} 실시간 관전 중이에요.`;
    } else if (!isMine) {
      titleEl.textContent = `${curPlayer ? curPlayer.name : '상대방'} 차례예요`;
      subEl.innerHTML = `${countBadge} 상대가 결정하고 있어요.`;
    } else if (isShaking) {
      titleEl.textContent = '손을 떼면 주사위가 쏟아져요';
      subEl.innerHTML = `${countBadge} 흔드는 방향으로 주사위가 굴러가요.`;
    } else if (isRolling) {
      titleEl.textContent = '주사위가 굴러가고 있어요';
      subEl.innerHTML = `${countBadge} 잠시만 기다려 주세요.`;
    } else if (rollsLeft === 3) {
      titleEl.textContent = _isDevMode() && curPlayer ? `${curPlayer.name} · 트레이를 잡고 흔드세요` : '트레이를 잡고 흔들어 굴리세요';
      subEl.innerHTML = `${countBadge} 누르거나 스페이스바로도 굴릴 수 있어요.`;
    } else if (rollsLeft > 0) {
      titleEl.textContent = '주사위를 보관하거나 다시 흔드세요';
      subEl.innerHTML = `${countBadge} 점수표 항목을 누르면 설명이 떠요.`;
    } else {
      titleEl.textContent = '점수표에서 한 칸을 고르세요';
      subEl.innerHTML = `${countBadge} 항목 이름을 누르면 규칙 설명 말풍선이 떠요.`;
    }
  }

  function _updateTurnHeader() {
    const roundMeta = document.getElementById('yh-round-meta');
    if (roundMeta) roundMeta.textContent = `${Math.min(currentRound, TOTAL_ROUNDS)}라운드 / ${TOTAL_ROUNDS}`;

    if (window.App && typeof window.App.updateInGameTurn === 'function') {
      window.App.updateInGameTurn(currentTurnIdx);
    }

    _updateRollsUI();
  }

  /* ═══════════════════════════════════════════════════════════════
     P2P 메시지 라우터 & 호스트 릴레이 & 관전자 스냅샷
     ═══════════════════════════════════════════════════════════════ */
  function _onMessage(data, senderId) {
    if (!data || typeof data !== 'object') return;

    if (isHost && senderId && senderId !== 'host') {
      if (['YACHT_START_SHAKE', 'YACHT_SHAKE_MOVE', 'YACHT_CANCEL_SHAKE', 'YACHT_ROLL_RESULT', 'YACHT_TOGGLE_KEEP', 'YACHT_CONFIRM_SCORE'].includes(data.type)) {
        const curPlayer = players[currentTurnIdx];
        if (!curPlayer || String(curPlayer.id) !== String(senderId)) return; // 현재 턴 플레이어 외 차단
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
      case 'YACHT_START_SHAKE':
        if (_isMyTurn()) break;
        _startShaking(false, false);
        break;

      case 'YACHT_SHAKE_MOVE':
        if (_isMyTurn() || !dice3D || !isShaking) break;
        dice3D.setCupDragTarget(data.nx || 0, data.nz || 0, data.vx || 0, data.vz || 0);
        break;

      case 'YACHT_CANCEL_SHAKE':
        if (_isMyTurn()) break;
        _cancelShakeToIdle(false);
        break;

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
        _finishRoll(false, sanitizedVals, clampedRollsLeft, data);
        break;
      }

      case 'YACHT_TOGGLE_KEEP':
        if (_isMyTurn()) break;
        if (Number.isInteger(data.idx) && data.idx >= 0 && data.idx < 5) {
          if (typeof data.kept === 'boolean') {
            keptDice[data.idx] = data.kept;
          }
        }
        if (Array.isArray(data.keptDice)) keptDice = data.keptDice.slice(0, 5).map(Boolean);
        if (Array.isArray(data.keeperSlotOfDie)) keeperSlotOfDie = data.keeperSlotOfDie.slice(0, 5);
        _updateDiceDisplay(Number.isInteger(data.idx) ? data.idx : 0, !!(Number.isInteger(data.idx) && keptDice[data.idx]));
        if (dice3D) dice3D.syncKeptState(keptDice, diceValues, rollsLeft, keeperSlotOfDie);
        _renderScoreSheet();
        if (typeof Sound !== 'undefined' && Sound.playPop) Sound.playPop();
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
        if (typeof Sound !== 'undefined' && Sound.playWordSubmit) Sound.playWordSubmit();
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
        _updateTurnHeader();
        _updateDiceDisplay();
        if (dice3D) dice3D.syncKeptState(keptDice, diceValues, rollsLeft, keeperSlotOfDie);
        _renderScoreSheet();
        break;
    }
  }

  // 🌟 관전자가 중간 입장했을 때 호스트가 보내는 스냅샷
  function sendSnapshotTo(targetPeerId) {
    if (!isHost) return;
    P2P.send({
      type: 'YACHT_SNAPSHOT',
      scoreSheets: scoreSheets,
      currentTurnIdx: currentTurnIdx,
      currentRound: currentRound,
      diceValues: diceValues,
      keptDice: keptDice,
      keeperSlotOfDie: keeperSlotOfDie,
      rollsLeft: rollsLeft
    }, targetPeerId);
  }

  /* ─── 헬퍼 ─── */
  function _isDevMode() {
    return !!(_context && _context.isDevMode);
  }

  function _isSpectator() {
    return !_isDevMode() && !!(_context && _context.isSpectator);
  }

  function _isHighlightedCol(p) {
    if (!p) return false;
    if (_isDevMode()) {
      return String(p.id) === String(players[currentTurnIdx]?.id);
    }
    return String(p.id) === String(myId);
  }

  function _isMyTurn() {
    if (_isDevMode()) return true;
    if (_isSpectator()) return false;
    const curPlayer = players[currentTurnIdx];
    if (!curPlayer) return false;
    return String(curPlayer.id) === String(myId);
  }

  function _escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function destroy() {
    _clearAlignTimeouts();
    _clearAutoRollTimers();
    if (finishGameTimer) {
      clearTimeout(finishGameTimer);
      finishGameTimer = null;
    }
    _hideComboOverlay();
    document.removeEventListener('click', _onDocumentClick);
    document.removeEventListener('keydown', _onKeyDown);
    if (_rollEndHandler) {
      const { btn, onStart, onMove, onEnd } = _rollEndHandler;
      if (btn) btn.removeEventListener('pointerdown', onStart);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      _rollEndHandler = null;
    }
    if (_canvasDragHandlers) {
      const { canvas, onPointerDown, onPointerMove, onPointerUp } = _canvasDragHandlers;
      if (canvas) {
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
      }
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      _canvasDragHandlers = null;
    }
    if (_onRapierReady) {
      window.removeEventListener('rapier-ready', _onRapierReady);
      _onRapierReady = null;
    }
    if (dice3D) {
      dice3D.destroy();
      dice3D = null;
    }
    P2P.offMessage(_onMessage);
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
    isGameOver = true;
    const layout = document.querySelector('.game-main-layout');
    if (layout) layout.classList.remove('yacht-wide-mode');
  }

  /* ── 인게임 탈주 처리 ── */
  function removePlayer(playerId) {
    if (isGameOver) return;
    const idx = players.findIndex(p => String(p.id) === String(playerId));
    if (idx === -1) return;
    players.splice(idx, 1);
    if (players.length === 0) return;
    if (idx < currentTurnIdx) currentTurnIdx = Math.max(0, currentTurnIdx - 1);
    else if (currentTurnIdx >= players.length) currentTurnIdx = 0;
    if (players.length === 1) {
      isGameOver = true;
      const winner = players[0];
      const iWon = String(winner.id) === String(myId) || (winner.isHost && isHost);
      if (finishGameTimer) clearTimeout(finishGameTimer);
      finishGameTimer = setTimeout(() => {
        finishGameTimer = null;
        _onResult && _onResult(iWon);
      }, 1500);
    }
  }

  return { init, destroy, sendSnapshotTo, removePlayer };
})();
if (typeof window !== 'undefined') window.YachtGame = YachtGame;
