/**
 * hub-controller.js — GachiArcade v5.0 Pure Event-Driven Hub Controller
 * - Replaces legacy js/ui-router.js (ZERO MutationObserver, ZERO compat-stubs).
 * - Syncs Featured/Catalog Grids, Room Hero Cover, Quick Switcher, Game Picker,
 *   Setup Modal, and Chat/Panel Drawers purely via UIBridge + GameCatalog.
 * - Exposes window.AppRouter for clean compatibility with existing controllers.
 */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const GC = () => window.GameCatalog || window.GameCovers;
  const Bridge = () => window.UIBridge;
  const VP = () => window.ViewportMode;

  let _currentNav = 'rooms';
  let _selectedSetupGame = 'gomoku';
  let _initialized = false;
  let _lastFocusedBeforeSetup = null;
  let _lastFocusedBeforePicker = null;
  const _tabScrollTop = { rooms: 0, games: 0, shop: 0, people: 0 };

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

  /* ── Navigation (with per-tab scroll preservation) ── */
  function navigate(page) {
    const allowed = ['rooms', 'games', 'shop', 'people'];
    if (!allowed.includes(page)) page = 'rooms';

    const prevView = document.querySelector(`.page-view[data-page-view="${_currentNav}"]`);
    if (prevView) _tabScrollTop[_currentNav] = prevView.scrollTop;

    _currentNav = page;
    const home = $('screen-home');
    if (home) home.setAttribute('data-page', page);

    document.querySelectorAll('.page-view[data-page-view]').forEach((el) => {
      el.classList.toggle('active', el.getAttribute('data-page-view') === page);
    });
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      if (btn.classList.contains('hub-brand') || btn.classList.contains('pc-sidebar-brand') || btn.classList.contains('link-more')) return;
      btn.classList.toggle('active', btn.getAttribute('data-nav') === page);
    });

    const b = Bridge();
    if (page === 'shop') {
      if (b) b.dispatch('syncShopTab', true);
    } else if (page === 'rooms') {
      if (b) b.dispatch('syncShopTab', false);
      const rc = $('lobby-room-card');
      if (rc) rc.classList.remove('hidden');
    }

    const nextView = document.querySelector(`.page-view[data-page-view="${page}"]`);
    if (nextView) {
      requestAnimationFrame(() => { nextView.scrollTop = _tabScrollTop[page] || 0; });
    }

    if (b) b.emit('nav:changed', { page });
  }

  /* ── Game Cover Tile Builder ── */
  function buildCoverTile(g) {
    return `
      <button type="button" class="game-cover-tile" data-game="${_escapeHtml(g.key)}" data-cats="${_escapeHtml(g.cats.join(' '))}">
        ${GC().renderCover(g.key)}
        <div class="gct-info">
          <strong>${_escapeHtml(g.title)}</strong>
          <span>${_escapeHtml(g.players)}</span>
        </div>
      </button>
    `;
  }

  function renderGamesGrids() {
    const gc = GC();
    if (!gc) return;

    const featured = $('featured-games-grid');
    if (featured) {
      const list = typeof gc.getFeatured === 'function' ? gc.getFeatured() : gc.list.slice(0, 8);
      featured.innerHTML = list.map(buildCoverTile).join('');
      featured.addEventListener('click', (e) => {
        const tile = e.target.closest('.game-cover-tile');
        if (!tile) return;
        openSetupModal('create', tile.getAttribute('data-game'));
      });
    }

    const grid = $('hub-games-grid');
    if (grid) {
      grid.innerHTML = gc.list.map(buildCoverTile).join('');
      grid.addEventListener('click', (e) => {
        const tile = e.target.closest('.game-cover-tile');
        if (!tile) return;
        openSetupModal('create', tile.getAttribute('data-game'));
      });

      const tabs = $('hub-genre-tabs');
      if (tabs) {
        tabs.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-genre]');
          if (!btn) return;
          const genre = btn.getAttribute('data-genre') || 'all';
          tabs.querySelectorAll('[data-genre]').forEach((b) => b.classList.toggle('active', b === btn));
          grid.querySelectorAll('.game-cover-tile').forEach((tile) => {
            const cats = (tile.getAttribute('data-cats') || '').split(/\s+/);
            tile.classList.toggle('hidden', genre !== 'all' && !cats.includes(genre));
          });
        });
      }
    }
  }

  /* ── Setup Modal (Create / Join by Code) ── */
  function updateSetupGamePreview(key) {
    const box = $('setup-game-preview');
    const note = $('capacity-spectator-note');
    const sel = $('setup-game-select');
    const trig = $('btn-setup-game-trigger');
    const grid = $('setup-game-grid');
    const gc = GC();
    if (!box || !gc) return;
    const g = gc.get(key);
    _selectedSetupGame = g.key;
    if (sel && sel.value !== g.key) sel.value = g.key;
    if (typeof window.__GA_setPendingGame === 'function') {
      window.__GA_setPendingGame(g.key);
    }
    if (trig) {
      trig.innerHTML = `
        <span class="sgt-thumb" style="background:${_escapeHtml(g.bg)};">${gc.renderImg(g.key)}</span>
        <span class="sgt-label">${_escapeHtml(g.title)}</span>
        <svg class="ga-lucide sgt-chevron" aria-hidden="true"><use href="assets/icons/arcade-sprite.svg?v=5.5.0#icon-chevron-down"></use></svg>
      `;
    }
    if (grid) {
      grid.querySelectorAll('.setup-game-option').forEach((opt) => {
        opt.classList.toggle('active', opt.getAttribute('data-game') === g.key);
      });
    }
    box.innerHTML = `
      <div class="sgp-thumb" style="background:${_escapeHtml(g.bg)};">${gc.renderImg(g.key)}</div>
      <div class="sgp-meta">
        <strong>${_escapeHtml(g.title)}</strong>
        <span>${_escapeHtml(g.desc)}</span>
      </div>
    `;
    if (note) note.classList.toggle('hidden', g.max >= 5);
  }

  function _toggleSetupGameGrid(forceOpen) {
    const picker = $('setup-game-picker');
    const grid = $('setup-game-grid');
    const trig = $('btn-setup-game-trigger');
    if (!picker || !grid) return;
    const next = typeof forceOpen === 'boolean' ? forceOpen : grid.classList.contains('hidden');
    grid.classList.toggle('hidden', !next);
    picker.classList.toggle('is-open', next);
    if (trig) trig.setAttribute('aria-expanded', next ? 'true' : 'false');
  }

  function initSetupGameSelect() {
    const sel = $('setup-game-select');
    const grid = $('setup-game-grid');
    const trig = $('btn-setup-game-trigger');
    const gc = GC();
    if (!sel || !gc || sel.dataset.ready) return;
    sel.innerHTML = gc.list.map((g) => `<option value="${_escapeHtml(g.key)}">${_escapeHtml(g.title)}</option>`).join('');
    sel.value = _selectedSetupGame;
    sel.dataset.ready = '1';
    sel.addEventListener('change', () => updateSetupGamePreview(sel.value));

    if (grid) {
      grid.innerHTML = gc.list.map((g) => `
        <button type="button" class="setup-game-option" data-game="${_escapeHtml(g.key)}">
          <span class="sgo-thumb" style="background:${_escapeHtml(g.bg)};">${gc.renderImg(g.key)}</span>
          <span class="sgo-title">${_escapeHtml(g.title)}</span>
        </button>
      `).join('');
      grid.addEventListener('click', (e) => {
        const opt = e.target.closest('.setup-game-option');
        if (!opt) return;
        updateSetupGamePreview(opt.getAttribute('data-game'));
        _toggleSetupGameGrid(false);
      });
    }
    if (trig) {
      trig.addEventListener('click', (e) => {
        e.stopPropagation();
        _toggleSetupGameGrid();
      });
    }
  }

  function openSetupModal(mode, gameKey) {
    const m = mode === 'join' ? 'join' : 'create';
    const modal = $('setup-modal');
    if (!modal) return;
    _lastFocusedBeforeSetup = document.activeElement;
    _toggleSetupGameGrid(false);
    updateSetupGamePreview(gameKey || _selectedSetupGame || 'gomoku');

    const title = $('setup-dialog-title');
    if (title) title.textContent = m === 'join' ? '코드로 입장' : '방 만들기';
    const tabBtn = $(m === 'join' ? 'tab-join' : 'tab-create');
    if (tabBtn) tabBtn.click();
    modal.classList.remove('hidden');

    if (m === 'join') {
      const codeInput = $('input-room-code');
      if (codeInput) setTimeout(() => { try { codeInput.focus(); } catch (_) {} }, 80);
    } else {
      const trig = $('btn-setup-game-trigger') || $('setup-game-select');
      if (trig) setTimeout(() => { try { trig.focus(); } catch (_) {} }, 60);
    }
  }

  function closeSetupModal() {
    _toggleSetupGameGrid(false);
    const modal = $('setup-modal');
    if (modal) modal.classList.add('hidden');
    if (_lastFocusedBeforeSetup && typeof _lastFocusedBeforeSetup.focus === 'function') {
      try { _lastFocusedBeforeSetup.focus(); } catch (_) {}
      _lastFocusedBeforeSetup = null;
    }
  }

  /* ── Room Hero Cover & Quick Switcher (Event-Driven by gameKey!) ── */
  function syncRoomCoverByKey(gameKey) {
    const gc = GC();
    const coverBox = $('tgh-cover-art');
    if (!gc || !coverBox) return;
    const g = gc.get(gameKey || 'gomoku');
    if (coverBox.dataset.gameKey === g.key) return;
    coverBox.dataset.gameKey = g.key;
    coverBox.style.background = g.bg;
    coverBox.innerHTML = gc.renderImg(g.key);
  }

  function syncRoomQuickSwitcher(roomState) {
    const strip = $('rqs-strip');
    if (!strip || !roomState) return;
    const gc = GC();
    if (!gc) return;

    const selectedKey = roomState.gameKey || 'gomoku';
    const isHost = Boolean(roomState.isHost);
    const isDev = Boolean(roomState.isDevMode);
    const players = Array.isArray(roomState.players) ? roomState.players : [];
    const activeCount = players.filter((p) => !p.isSpectator).length;

    strip.querySelectorAll('.rqs-chip').forEach((chip) => {
      const key = chip.getAttribute('data-game');
      const g = gc.get(key);
      const isOverCap = !isDev && activeCount > g.max;
      chip.classList.toggle('selected', key === selectedKey);
      chip.classList.toggle('disabled-3p', isOverCap);
      chip.classList.toggle('disabled-game', !isHost || isOverCap);
      chip.title = isOverCap
        ? `${g.title}은(는) ${g.max}인 전용 게임입니다 (현재 참여 ${activeCount}명)`
        : `${g.title} (${g.players})`;
    });
  }

  function hydratePickerAndRoomCover() {
    const gc = GC();
    if (!gc) return;

    document.querySelectorAll('#room-game-grid .room-game-btn').forEach((tile) => {
      const key = tile.getAttribute('data-game');
      const slot = tile.querySelector('.rgb-cover');
      if (slot && key && !slot.dataset.ready) {
        const g = gc.get(key);
        slot.style.background = g.bg;
        slot.innerHTML = gc.renderImg(g.key);
        slot.dataset.ready = '1';
      }
    });

    const strip = $('rqs-strip');
    if (strip) {
      strip.innerHTML = gc.list.map((g) => `
        <button type="button" class="rqs-chip rqs-card" data-game="${_escapeHtml(g.key)}" title="${_escapeHtml(g.title)} (${_escapeHtml(g.players)})">
          <span class="rqs-thumb" style="background:${_escapeHtml(g.bg)};">${gc.renderImg(g.key)}</span>
          <span class="rqs-meta">
            <span class="rqs-title">${_escapeHtml(g.title)}</span>
            <span class="rqs-players">${_escapeHtml(g.players)}</span>
          </span>
        </button>
      `).join('');

      strip.addEventListener('click', (e) => {
        const chip = e.target.closest('.rqs-chip');
        if (!chip) return;
        const gKey = chip.getAttribute('data-game');
        if (Bridge()) Bridge().selectRoomGame(gKey);
      });
    }

    const rqsAllBtn = $('btn-rqs-all');
    if (rqsAllBtn) {
      rqsAllBtn.addEventListener('click', () => {
        const openBtn = $('btn-open-game-picker');
        if (openBtn) openBtn.click();
      });
    }

    syncRoomCoverByKey('gomoku');
  }

  /* ── Game Picker Sheet / Modal ── */
  function initGamePicker() {
    const modal = $('game-picker-modal');
    const openBtn = $('btn-open-game-picker');
    const closeBtn = $('btn-close-game-picker');
    const searchInput = $('input-picker-search');
    const catTabs = $('picker-cat-tabs');
    const grid = $('room-game-grid');
    if (!modal || !grid) return;

    let activeCat = 'all';
    let q = '';

    const applyFilter = () => {
      const kw = q.trim().toLowerCase();
      grid.querySelectorAll('.room-game-btn').forEach((tile) => {
        const cats = (tile.getAttribute('data-cat') || '').split(/\s+/);
        const txt = (tile.textContent || '').toLowerCase();
        tile.classList.toggle('is-filtered-out', !((activeCat === 'all' || cats.includes(activeCat)) && (!kw || txt.includes(kw))));
      });
    };

    const closePicker = () => {
      modal.classList.add('hidden');
      if (_lastFocusedBeforePicker && typeof _lastFocusedBeforePicker.focus === 'function') {
        try { _lastFocusedBeforePicker.focus(); } catch (_) {}
        _lastFocusedBeforePicker = null;
      }
    };

    if (openBtn) {
      openBtn.addEventListener('click', () => {
        _lastFocusedBeforePicker = document.activeElement;
        modal.classList.remove('hidden');
        if (searchInput) {
          searchInput.value = '';
          q = '';
          applyFilter();
          if (!_isMobile()) setTimeout(() => searchInput.focus(), 50);
        }
      });
    }
    if (closeBtn) closeBtn.addEventListener('click', closePicker);
    modal.addEventListener('click', (e) => { if (e.target === modal) closePicker(); });
    if (searchInput) searchInput.addEventListener('input', () => { q = searchInput.value || ''; applyFilter(); });
    if (catTabs) {
      catTabs.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-pcat]');
        if (!btn) return;
        activeCat = btn.getAttribute('data-pcat') || 'all';
        catTabs.querySelectorAll('[data-pcat]').forEach((b) => b.classList.toggle('active', b === btn));
        applyFilter();
      });
    }
    grid.addEventListener('click', (e) => {
      const tile = e.target.closest('.room-game-btn');
      if (!tile || tile.classList.contains('disabled-game') || tile.classList.contains('disabled-3p')) return;
      setTimeout(() => modal.classList.add('hidden'), 90);
    });
  }

  /* ── Drawers, Modals & Bridges ── */
  function toggleChatDrawer(open) {
    const chatDrawer = $('lobby-chat-card');
    const chatBackdrop = $('lobby-mobile-chat-backdrop');
    if (!chatDrawer) return;
    const next = typeof open === 'boolean' ? open : !chatDrawer.classList.contains('is-open');
    chatDrawer.classList.toggle('is-open', next);
    if (chatBackdrop) {
      chatBackdrop.classList.toggle('hidden', !(next && _isMobile()));
    }
    if (next) {
      const badge = $('lobby-mobile-chat-badge');
      if (badge) badge.classList.add('hidden');
      const msg = $('lobby-chat-messages');
      if (msg) requestAnimationFrame(() => { msg.scrollTop = msg.scrollHeight; });
    }
    if (window.ShellDesktop && typeof window.ShellDesktop.syncChatButtonState === 'function') {
      window.ShellDesktop.syncChatButtonState();
    }
  }

  function initDrawersAndModals() {
    const chatBtn = $('btn-toggle-chat-drawer');
    const chatClose = $('btn-close-lobby-mobile-chat');
    const chatBackdrop = $('lobby-mobile-chat-backdrop');
    if (chatBtn) chatBtn.addEventListener('click', () => toggleChatDrawer());
    if (chatClose) chatClose.addEventListener('click', () => toggleChatDrawer(false));
    if (chatBackdrop) chatBackdrop.addEventListener('click', () => toggleChatDrawer(false));

    // Direct UIBridge profile open/close (zero hidden compat stubs)
    const profChip = $('hub-user-chip');
    const profClose = $('btn-close-profile-ui');
    if (profChip) {
      profChip.addEventListener('click', () => {
        if (Bridge()) Bridge().openModal('profile');
      });
    }
    if (profClose) {
      profClose.addEventListener('click', () => {
        if (Bridge()) Bridge().closeModal('profile');
      });
    }

    // Setup Modal
    const hubCreate = $('btn-hub-create');
    if (hubCreate) hubCreate.addEventListener('click', () => openSetupModal('create', _selectedSetupGame));
    document.querySelectorAll('[data-open-setup]').forEach((el) => {
      el.addEventListener('click', () => openSetupModal(el.getAttribute('data-open-setup')));
    });
    const setupClose = $('btn-close-setup-modal');
    const setupModal = $('setup-modal');
    if (setupClose) setupClose.addEventListener('click', closeSetupModal);
    if (setupModal) setupModal.addEventListener('click', (e) => { if (e.target === setupModal) closeSetupModal(); });
    if ($('tab-create')) $('tab-create').addEventListener('click', () => { if ($('setup-dialog-title')) $('setup-dialog-title').textContent = '방 만들기'; });
    if ($('tab-join')) $('tab-join').addEventListener('click', () => { if ($('setup-dialog-title')) $('setup-dialog-title').textContent = '코드로 입장'; });

    // Inline quick-join form (legacy mobile fallback kept clean)
    const qForm = $('quick-join-form');
    const qInput = $('quick-join-code');
    if (qInput) {
      qInput.addEventListener('input', () => {
        qInput.value = (qInput.value || '').replace(/\D/g, '').slice(0, 4);
      });
    }
    if (qForm && qInput) {
      qForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const code = (qInput.value || '').replace(/\D/g, '').slice(0, 4);
        if (code.length !== 4) { openSetupModal('join'); return; }
        if (Bridge()) Bridge().joinRoom(code);
      });
    }

    // In-game panel toggle (Desktop toggles rail / Mobile opens chat bottom sheet)
    const gToggle = $('btn-game-panel-toggle');
    const gScreen = $('screen-game');
    const minChat = $('btn-min-game-chat');
    const fabChat = $('btn-fab-game-chat');
    if (minChat && gScreen) minChat.addEventListener('click', () => gScreen.classList.add('chat-minimized'));
    if (fabChat && gScreen) {
      fabChat.addEventListener('click', () => {
        gScreen.classList.remove('rail-collapsed', 'chat-minimized');
        const m = $('game-chat-messages');
        if (m) requestAnimationFrame(() => { m.scrollTop = m.scrollHeight; });
      });
    }
    if (gToggle && gScreen) {
      gToggle.addEventListener('click', () => {
        if (!_isMobile()) {
          gScreen.classList.toggle('rail-collapsed');
        } else {
          const cp = $('game-chat-panel');
          const bd = $('mobile-chat-backdrop');
          const open = cp && cp.classList.contains('mobile-open');
          if (cp) cp.classList.toggle('mobile-open', !open);
          if (bd) bd.classList.toggle('hidden', open);
          if (!open) {
            if ($('mobile-chat-badge')) $('mobile-chat-badge').classList.add('hidden');
            if ($('game-side-chat-badge')) $('game-side-chat-badge').classList.add('hidden');
            const m = $('game-chat-messages');
            if (m) requestAnimationFrame(() => { m.scrollTop = m.scrollHeight; });
          }
        }
      });
    }

    // Escape closes top overlay / picker / setup / chat
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const picker = $('game-picker-modal');
      const chatDrawer = $('lobby-chat-card');
      const homeActive = $('screen-home') && $('screen-home').classList.contains('active');
      const otherOverlay = document.querySelector('.overlay:not(.hidden)');
      if (picker && !picker.classList.contains('hidden')) picker.classList.add('hidden');
      else if (setupModal && !setupModal.classList.contains('hidden')) closeSetupModal();
      else if (otherOverlay) return;
      else if (homeActive && chatDrawer && chatDrawer.classList.contains('is-open')) toggleChatDrawer(false);
    });
  }

  function _subscribeBridge() {
    const b = Bridge();
    if (!b) return;
    b.on('screen:changed', (payload) => {
      if (payload && payload.screen === 'room') closeSetupModal();
      if (payload && payload.screen !== 'home' && _isMobile()) toggleChatDrawer(false);
    });
    b.on('room:stateChanged', (state) => {
      if (!state) return;
      syncRoomCoverByKey(state.gameKey);
      syncRoomQuickSwitcher(state);
    });
    const initRoom = b.getState('room');
    if (initRoom) {
      syncRoomCoverByKey(initRoom.gameKey);
      syncRoomQuickSwitcher(initRoom);
    }
  }

  function init() {
    if (_initialized) return;
    _initialized = true;
    document.querySelectorAll('[data-nav]').forEach((el) => {
      el.addEventListener('click', () => navigate(el.getAttribute('data-nav')));
    });

    renderGamesGrids();
    hydratePickerAndRoomCover();
    initSetupGameSelect();
    initGamePicker();
    initDrawersAndModals();
    _subscribeBridge();
    let _lastShell = VP() && typeof VP().isMobile === 'function' ? (VP().isMobile() ? 'mobile' : 'desktop') : (window.innerWidth <= 960 ? 'mobile' : 'desktop');
    if (VP() && typeof VP().subscribe === 'function') {
      VP().subscribe((st) => {
        if (!st || st.shell === _lastShell) return;
        _lastShell = st.shell;
        const chatBd = $('lobby-mobile-chat-backdrop');
        if (st.shell === 'desktop') {
          if (chatBd) chatBd.classList.add('hidden');
        } else {
          toggleChatDrawer(false);
        }
      });
    }
    navigate('rooms');
  }

  window.AppRouter = { navigate, openSetupModal, closeSetupModal, toggleChatDrawer };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
