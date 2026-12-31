/**
 * shell-mobile.js — GachiArcade v5.0 Dedicated Mobile Controller (≤960px)
 * - Sticky Dual Thumb CTA ([+ 방 만들기 | 코드 입장])
 * - Mobile Games inline search bar toggle
 * - Mobile People 3-Segment Switcher (접속 중 | 내 친구 | 받은 신청)
 * - Mobile In-Game participant popover toggle (gives board 100% height)
 * - Bottom Sheet swipe-down-to-close gestures (respects inner scrollTop)
 */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const Bridge = () => window.UIBridge;
  const Catalog = () => window.GameCatalog || window.GameCovers;
  const VP = () => window.ViewportMode;

  let _initialized = false;
  let _peopleTab = 'online';

  function _isMobile() {
    if (VP() && typeof VP().isMobile === 'function') return VP().isMobile();
    return window.innerWidth <= 960;
  }

  function _escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ── Mobile Games Search Toggle ── */
  function _filterMobileGames(query) {
    const grid = $('hub-games-grid');
    const gc = Catalog();
    if (!grid || !gc || typeof gc.filter !== 'function') return;
    const activeTab = document.querySelector('#hub-genre-tabs [data-genre].active');
    const genre = activeTab ? activeTab.getAttribute('data-genre') : 'all';
    const items = gc.filter({ genre, query });
    if (items.length === 0) {
      grid.innerHTML = `<div class="ga-empty-inline" style="grid-column: 1 / -1;"><span>검색 결과가 없어요.</span></div>`;
      return;
    }
    grid.innerHTML = items.map((g) => `
      <button type="button" class="game-cover-tile" data-game="${_escapeHtml(g.key)}" data-cats="${_escapeHtml(g.cats.join(' '))}">
        ${gc.renderCover(g.key)}
        <div class="gct-info">
          <strong>${_escapeHtml(g.title)}</strong>
          <span>${_escapeHtml(g.players)}</span>
        </div>
      </button>
    `).join('');
  }

  /* ── Mobile People 3-Segment Tabs ── */
  function _renderMobileFriendsSnapshot(data) {
    const friendsListEl = $('mob-friends-list');
    const reqListEl = $('mob-requests-list');
    const reqBadge = $('mob-req-badge');
    const friends = (data && Array.isArray(data.friends)) ? data.friends : [];
    const requests = (data && Array.isArray(data.requests)) ? data.requests : [];

    if (reqBadge) {
      reqBadge.textContent = requests.length > 99 ? '99+' : String(requests.length);
      reqBadge.classList.toggle('hidden', requests.length === 0);
    }

    if (friendsListEl) {
      if (friends.length === 0) {
        friendsListEl.innerHTML = `<div class="ga-empty-inline"><span>아직 추가한 친구가 없어요.</span></div>`;
      } else {
        friendsListEl.innerHTML = friends.map((f) => `
          <div class="ga-row">
            <div class="ga-row-leading">
              <div class="ga-avatar sm" style="background-color:${_escapeHtml(f.avatarColor || '#00875a')};"><i class="${_escapeHtml(f.avatarIcon || 'ga-avatar ga-av-dog')}"></i></div>
            </div>
            <div class="ga-row-content">
              <span class="ga-row-title">${_escapeHtml(f.name || '플레이어')}</span>
              <span class="ga-row-meta">Lv.${Number(f.level) || 1}</span>
            </div>
            <div class="ga-row-trailing">
              <button type="button" class="ga-btn ga-btn-secondary ga-btn-sm" data-mob-open-friends="list">관리</button>
            </div>
          </div>
        `).join('');
      }
    }

    if (reqListEl) {
      if (requests.length === 0) {
        reqListEl.innerHTML = `<div class="ga-empty-inline"><span>받은 친구 신청이 없어요.</span></div>`;
      } else {
        reqListEl.innerHTML = requests.map((r) => `
          <div class="ga-row">
            <div class="ga-row-leading">
              <div class="ga-avatar sm" style="background-color:${_escapeHtml(r.avatarColor || '#00875a')};"><i class="${_escapeHtml(r.avatarIcon || 'ga-avatar ga-av-dog')}"></i></div>
            </div>
            <div class="ga-row-content">
              <span class="ga-row-title">${_escapeHtml(r.fromName || r.name || '플레이어')}</span>
              <span class="ga-row-meta">친구 신청</span>
            </div>
            <div class="ga-row-trailing">
              <button type="button" class="ga-btn ga-btn-primary ga-btn-sm" data-mob-open-friends="requests">확인</button>
            </div>
          </div>
        `).join('');
      }
    }
  }

  function _switchPeopleTab(tab) {
    _peopleTab = tab;
    const seg = $('mob-people-seg');
    if (seg) {
      seg.querySelectorAll('[data-mob-people]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-mob-people') === tab);
      });
    }
    const onlineCard = $('online-users-card');
    const friendsPane = $('mob-pane-friends');
    const reqPane = $('mob-pane-requests');
    if (onlineCard) onlineCard.classList.toggle('hidden', _isMobile() && tab !== 'online');
    if (friendsPane) friendsPane.classList.toggle('active', tab === 'friends');
    if (reqPane) reqPane.classList.toggle('active', tab === 'requests');
  }

  /* ── Swipe-Down-to-Close Bottom Sheet Helper ── */
  function _attachSheetSwipeClose(sheetEl, closeFn) {
    if (!sheetEl || sheetEl._swipeBound) return;
    sheetEl._swipeBound = true;
    let startY = 0;
    let currentDelta = 0;
    let tracking = false;

    sheetEl.addEventListener('touchstart', (e) => {
      if (!_isMobile() || !e.touches || e.touches.length !== 1) return;
      const fromHandle = Boolean(e.target.closest('.ga-sheet-handle, .chat-drawer-head, .picker-head'));
      if (!fromHandle) return;
      startY = e.touches[0].clientY;
      currentDelta = 0;
      tracking = true;
      sheetEl.style.transition = 'none';
    }, { passive: true });

    sheetEl.addEventListener('touchmove', (e) => {
      if (!tracking || !e.touches || e.touches.length !== 1) return;
      currentDelta = e.touches[0].clientY - startY;
      if (currentDelta > 0) {
        sheetEl.style.transform = `translateY(${Math.min(currentDelta, 320)}px)`;
      }
    }, { passive: true });

    const endDrag = () => {
      if (!tracking) return;
      tracking = false;
      sheetEl.style.transition = '';
      sheetEl.style.transform = '';
      if (currentDelta >= 90) closeFn();
      currentDelta = 0;
    };

    sheetEl.addEventListener('touchend', endDrag, { passive: true });
    sheetEl.addEventListener('touchcancel', endDrag, { passive: true });
  }

  function _bindControls() {
    // Sticky dual thumb CTA bar
    const mobCreate = $('btn-mob-lobby-create');
    const mobCode = $('btn-mob-lobby-code');
    if (mobCreate) {
      mobCreate.addEventListener('click', () => {
        if (Bridge()) Bridge().openSetup({ mode: 'create' });
      });
    }
    if (mobCode) {
      mobCode.addEventListener('click', () => {
        if (Bridge()) Bridge().openSetup({ mode: 'join' });
      });
    }

    // Mobile Games search toggle
    const searchToggle = $('btn-mob-games-search');
    const searchRow = $('mob-games-search-row');
    const searchInput = $('mob-games-search-input');
    if (searchToggle && searchRow) {
      searchToggle.addEventListener('click', () => {
        const willOpen = searchRow.classList.contains('hidden');
        searchRow.classList.toggle('hidden', !willOpen);
        if (willOpen && searchInput) {
          setTimeout(() => { try { searchInput.focus(); } catch (_) {} }, 60);
        } else if (searchInput) {
          searchInput.value = '';
          _filterMobileGames('');
        }
      });
    }
    if (searchInput) {
      searchInput.addEventListener('input', () => _filterMobileGames(searchInput.value || ''));
    }

    // Mobile People 3-segment tabs
    const seg = $('mob-people-seg');
    if (seg) {
      seg.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-mob-people]');
        if (!btn) return;
        _switchPeopleTab(btn.getAttribute('data-mob-people'));
      });
    }
    const peoplePage = $('page-people');
    if (peoplePage) {
      peoplePage.addEventListener('click', (e) => {
        const manageBtn = e.target.closest('[data-mob-open-friends]');
        if (!manageBtn) return;
        const tab = manageBtn.getAttribute('data-mob-open-friends') || 'list';
        if (Bridge()) Bridge().openModal('friends', { tab });
      });
    }

    // Mobile In-Game participants popover toggle
    const gPlayersBtn = $('btn-mob-game-players');
    const gPlayersBox = $('game-players-box');
    if (gPlayersBtn && gPlayersBox) {
      gPlayersBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = gPlayersBox.classList.toggle('mob-sheet-open');
        gPlayersBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      document.addEventListener('click', (e) => {
        if (!_isMobile() || !gPlayersBox.classList.contains('mob-sheet-open')) return;
        if (!gPlayersBox.contains(e.target) && !gPlayersBtn.contains(e.target)) {
          gPlayersBox.classList.remove('mob-sheet-open');
          gPlayersBtn.setAttribute('aria-expanded', 'false');
        }
      });
    }

    // Bottom sheet swipe-down close bindings
    _attachSheetSwipeClose($('lobby-chat-card'), () => {
      if (window.AppRouter && typeof window.AppRouter.toggleChatDrawer === 'function') {
        window.AppRouter.toggleChatDrawer(false);
      }
    });
    _attachSheetSwipeClose($('room-chat-panel'), () => {
      const btn = $('btn-close-room-mobile-chat');
      if (btn) btn.click();
    });
    _attachSheetSwipeClose($('game-chat-panel'), () => {
      const btn = $('btn-close-mobile-chat');
      if (btn) btn.click();
    });
    const pickerSheet = document.querySelector('#game-picker-modal .picker-sheet');
    if (pickerSheet) {
      _attachSheetSwipeClose(pickerSheet, () => {
        const modal = $('game-picker-modal');
        if (modal) modal.classList.add('hidden');
      });
    }
  }

  function _syncViewportVisibility() {
    const onlineCard = $('online-users-card');
    if (!onlineCard) return;
    if (!_isMobile()) {
      onlineCard.classList.remove('hidden');
      const gPlayersBox = $('game-players-box');
      if (gPlayersBox) gPlayersBox.classList.remove('mob-sheet-open');
    } else {
      onlineCard.classList.toggle('hidden', _peopleTab !== 'online');
    }
  }

  function _subscribeBridge() {
    const b = Bridge();
    if (!b) return;
    b.on('friends:updated', _renderMobileFriendsSnapshot);
    b.on('viewport:changed', _syncViewportVisibility);
    b.on('screen:changed', () => {
      const gPlayersBox = $('game-players-box');
      if (gPlayersBox) gPlayersBox.classList.remove('mob-sheet-open');
    });

    const initFriends = b.getState('friends');
    if (initFriends) _renderMobileFriendsSnapshot(initFriends);
  }

  function init() {
    if (_initialized) return;
    _initialized = true;
    _bindControls();
    _subscribeBridge();
    _syncViewportVisibility();
  }

  window.ShellMobile = { init, switchPeopleTab: _switchPeopleTab };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
