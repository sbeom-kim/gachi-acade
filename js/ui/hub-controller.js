/**
 * hub-controller.js — GachiArcade v6.1 Event-Driven Lobby & Room Controller
 * - "몇 명이서 해요?" (2~8명 필터, GameCatalog min/max 기준)
 * - 상단 메뉴 내비게이션 (로비/게임 통합, 상점, 친구, 채팅 기본 닫힘 + 숫자 배지, 설정)
 * - 간소화된 방 만들기 모달 (게임 · 공개 여부 · 인원)
 * - 대기실 단일 게임 선택("다른 게임" -> #game-picker-modal)
 */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const GC = () => window.GameCatalog || window.GameCovers;
  const Bridge = () => window.UIBridge;
  const VP = () => window.ViewportMode;

  let _currentNav = 'rooms';
  let _selectedSetupGame = 'gomoku';
  let _selectedPlayerCount = 2;
  let _lobbyUnreadCount = 0;
  let _initialized = false;
  let _lastFocusedBeforeSetup = null;
  let _lastFocusedBeforePicker = null;
  const _tabScrollTop = { rooms: 0, shop: 0, people: 0 };

  function _isMobile() {
    if (VP() && typeof VP().isMobile === 'function') return VP().isMobile();
    return window.innerWidth <= 760;
  }

  function _escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function _formatPlayersLabel(g) {
    if (!g) return '2명';
    return g.min === g.max ? `${g.min}명` : `${g.min}~${g.max}명`;
  }

  function _formatHeadingForCount(count, total) {
    if (count === 2) return `둘이서 되는 게임 ${total}개`;
    return `${count}명이서 되는 게임 ${total}개`;
  }

  /* ── Navigation (rooms & games share the unified "몇 명이서 해요?" lobby) ── */
  function navigate(page) {
    const normalized = (page === 'games' || page === 'rooms') ? 'rooms' : (['shop', 'people'].includes(page) ? page : 'rooms');

    const prevView = document.querySelector(`.page-view[data-page-view="${_currentNav}"]`);
    if (prevView) _tabScrollTop[_currentNav] = prevView.scrollTop;

    _currentNav = normalized;
    const home = $('screen-home');
    if (home) home.setAttribute('data-page', normalized);

    document.querySelectorAll('.page-view[data-page-view]').forEach((el) => {
      el.classList.toggle('active', el.getAttribute('data-page-view') === normalized);
    });
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      if (btn.classList.contains('hub-brand')) return;
      const target = btn.getAttribute('data-nav');
      const isActive = (normalized === 'rooms' && (target === 'rooms' || target === 'games')) || target === normalized;
      btn.classList.toggle('active', isActive);
    });

    const b = Bridge();
    if (normalized === 'shop') {
      if (b) b.dispatch('syncShopTab', true);
    } else if (normalized === 'rooms') {
      if (b) b.dispatch('syncShopTab', false);
    }

    const nextView = document.querySelector(`.page-view[data-page-view="${normalized}"]`);
    if (nextView) {
      requestAnimationFrame(() => { nextView.scrollTop = _tabScrollTop[normalized] || 0; });
    }

    if (b) b.emit('nav:changed', { page: normalized });
  }

  /* ── Game Cover Tile Builder & "몇 명이서 해요?" (2~8명 필터) ── */
  function buildCoverTile(g) {
    return `
      <button type="button" class="game-cover-tile" data-game="${_escapeHtml(g.key)}" data-min="${g.min}" data-max="${g.max}">
        ${GC().renderCover(g.key)}
        <div class="gct-info">
          <strong>${_escapeHtml(g.title)}</strong>
          <span>${_escapeHtml(_formatPlayersLabel(g))}</span>
        </div>
      </button>
    `;
  }

  function filterGamesByPlayerCount() {
    const gc = GC();
    const grid = $('hub-games-grid');
    const heading = $('lobby-games-heading');
    if (!gc || !grid) return;

    grid.innerHTML = gc.list.map(buildCoverTile).join('');
    if (heading) {
      heading.textContent = `모든 게임 ${gc.list.length}개`;
    }
  }

  function renderGamesGrids() {
    const gc = GC();
    if (!gc) return;

    const grid = $('hub-games-grid');
    if (grid && !grid.dataset.bound) {
      grid.dataset.bound = '1';
      grid.addEventListener('click', (e) => {
        const tile = e.target.closest('.game-cover-tile');
        if (!tile) return;
        const gKey = tile.getAttribute('data-game');
        const g = gc.get(gKey);
        const cap = Math.max(2, Math.min(g.max, Math.min(4, g.max)));
        if (typeof window.__GA_setSetupCapacity === 'function') {
          window.__GA_setSetupCapacity(cap);
        }
        openSetupModal('create', gKey);
      });
    }

    filterGamesByPlayerCount();
  }

  /* ── Setup Modal (게임 · 공개 여부 · 인원만 깔끔하게) ── */
  function updateSetupGamePreview(key) {
    const box = $('setup-game-preview');
    const note = $('capacity-spectator-note');
    const sel = $('setup-game-select');
    const trig = $('btn-setup-game-trigger');
    const grid = $('setup-game-grid');
    const gc = GC();
    if (!gc) return;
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
        <svg class="ga-lucide sgt-chevron" aria-hidden="true"><use href="assets/icons/lucide-sprite.svg#icon-chevron-down"></use></svg>
      `;
    }
    if (grid) {
      grid.querySelectorAll('.setup-game-option').forEach((opt) => {
        opt.classList.toggle('active', opt.getAttribute('data-game') === g.key);
      });
    }
    if (box) {
      box.innerHTML = `
        <div class="sgp-thumb" style="background:${_escapeHtml(g.bg)};">${gc.renderImg(g.key)}</div>
        <div class="sgp-meta">
          <strong>${_escapeHtml(g.title)}</strong>
          <span>${_escapeHtml(_formatPlayersLabel(g))}</span>
        </div>
      `;
    }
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
      if (codeInput) setTimeout(() => { try { codeInput.focus(); } catch (err) { console.warn('[Hub] focus warn:', err); } }, 80);
    } else {
      const trig = $('btn-setup-game-trigger') || $('setup-game-select');
      if (trig) setTimeout(() => { try { trig.focus(); } catch (err) { console.warn('[Hub] focus warn:', err); } }, 60);
    }
  }

  function closeSetupModal() {
    _toggleSetupGameGrid(false);
    const modal = $('setup-modal');
    if (modal) modal.classList.add('hidden');
    if (_lastFocusedBeforeSetup && _lastFocusedBeforeSetup.isConnected && _lastFocusedBeforeSetup.offsetParent !== null && typeof _lastFocusedBeforeSetup.focus === 'function') {
      try { _lastFocusedBeforeSetup.focus(); } catch (err) { console.warn('[Hub] focus restore warn:', err); }
    }
    _lastFocusedBeforeSetup = null;
  }

  /* ── Room Hero Cover & Single Game Picker ── */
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

  function _syncInlineRoomGames(state) {
    const listEl = $('room-inline-game-list');
    const gc = GC();
    if (!listEl || !gc) return;
    const selectedKey = (state && state.gameKey) || 'gomoku';
    const isHost = Boolean(state && (state.isHost || state.isDevMode));
    const isDev = Boolean(state && state.isDevMode);
    const activeCount = (state && Array.isArray(state.players))
      ? state.players.filter((p) => !p.isSpectator).length
      : 1;

    listEl.querySelectorAll('.rig-card').forEach((btn) => {
      const gKey = btn.getAttribute('data-game');
      const g = gc.get(gKey);
      const isOverCap = !isDev && g && g.max && activeCount > g.max;
      const isSelected = gKey === selectedKey;
      btn.classList.toggle('selected', isSelected);
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      btn.classList.toggle('disabled-3p', isOverCap);
      btn.classList.toggle('disabled-game', !isHost || isOverCap);
      if (isOverCap) {
        btn.title = `${g.title}은(는) ${g.max}명까지 할 수 있어요`;
      } else {
        btn.title = g.title;
      }
    });
  }

  function _initInlineRoomGames() {
    const listEl = $('room-inline-game-list');
    const gc = GC();
    if (!listEl || !gc || listEl.dataset.ready) return;
    listEl.dataset.ready = '1';
    listEl.innerHTML = gc.list.map((g) => `
      <button type="button" class="rig-card" role="option" aria-selected="false" data-game="${_escapeHtml(g.key)}">
        <span class="rig-thumb" style="background:${_escapeHtml(g.bg)};">${gc.renderImg(g.key)}</span>
        <span class="rig-info">
          <strong>${_escapeHtml(g.title)}</strong>
          <span>${_escapeHtml(_formatPlayersLabel(g))}</span>
        </span>
      </button>
    `).join('');
    listEl.addEventListener('click', (e) => {
      const card = e.target.closest('.rig-card');
      if (!card) return;
      const gKey = card.getAttribute('data-game');
      const srcBtn = document.querySelector(`#room-game-grid .room-game-btn[data-game="${gKey}"]`);
      if (srcBtn) srcBtn.click();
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

    _initInlineRoomGames();
    syncRoomCoverByKey('gomoku');
  }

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
      if (_lastFocusedBeforePicker && _lastFocusedBeforePicker.isConnected && _lastFocusedBeforePicker.offsetParent !== null && typeof _lastFocusedBeforePicker.focus === 'function') {
        try { _lastFocusedBeforePicker.focus(); } catch (err) { console.warn('[Hub] picker focus warn:', err); }
      }
      _lastFocusedBeforePicker = null;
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
      setTimeout(() => {
        modal.classList.add('hidden');
        if (window.GachiModalFocus && typeof window.GachiModalFocus.sync === 'function') {
          window.GachiModalFocus.sync();
        }
      }, 90);
    });
  }

  /* ── Lobby Chat Drawer (기본 닫힘 + 숫자 미읽음 배지) ── */
  function _renderUnreadBadge() {
    const badge = $('lobby-chat-unread-badge');
    if (!badge) return;
    if (_lobbyUnreadCount > 0) {
      badge.textContent = _lobbyUnreadCount > 99 ? '99+' : String(_lobbyUnreadCount);
      badge.classList.remove('hidden');
    } else {
      badge.textContent = '0';
      badge.classList.add('hidden');
    }
  }

  function toggleChatDrawer(open) {
    const chatDrawer = $('lobby-chat-card');
    const chatBackdrop = $('lobby-mobile-chat-backdrop');
    const chatBtn = $('btn-toggle-chat-drawer');
    if (!chatDrawer) return;
    const next = typeof open === 'boolean' ? open : !chatDrawer.classList.contains('is-open');
    chatDrawer.classList.toggle('is-open', next);
    chatDrawer.classList.toggle('mobile-open', next && _isMobile());
    if (chatBtn) {
      chatBtn.classList.toggle('active', next);
      chatBtn.setAttribute('aria-pressed', next ? 'true' : 'false');
    }
    if (chatBackdrop) {
      chatBackdrop.classList.toggle('hidden', !(next && _isMobile()));
    }
    if (next) {
      _lobbyUnreadCount = 0;
      _renderUnreadBadge();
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

    // In-game panel toggle (legacy games)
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

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const picker = $('game-picker-modal');
      const emptyInv = $('empty-seat-invite-modal');
      const inviteNick = $('overlay-invite-nickname');
      const chatDrawer = $('lobby-chat-card');
      const homeActive = $('screen-home') && $('screen-home').classList.contains('active');
      const otherOverlay = document.querySelector('.overlay:not(.hidden)');
      if (emptyInv && !emptyInv.classList.contains('hidden')) emptyInv.classList.add('hidden');
      else if (inviteNick && !inviteNick.classList.contains('hidden')) inviteNick.classList.add('hidden');
      else if (picker && !picker.classList.contains('hidden')) picker.classList.add('hidden');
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
      if (payload && payload.screen !== 'home') toggleChatDrawer(false);
    });
    b.on('room:stateChanged', (state) => {
      if (!state) return;
      syncRoomCoverByKey(state.gameKey);
      _syncInlineRoomGames(state);
    });
    b.on('chat:message', (msg) => {
      if (!msg || msg.scope !== 'lobby' || msg.isMe) return;
      const drawer = $('lobby-chat-card');
      if (drawer && !drawer.classList.contains('is-open')) {
        _lobbyUnreadCount += 1;
        _renderUnreadBadge();
      }
    });
    const initRoom = b.getState('room');
    if (initRoom) {
      syncRoomCoverByKey(initRoom.gameKey);
      _syncInlineRoomGames(initRoom);
    }
  }

  /* ── 전역 모달 포커스 가둠(Tab 트랩) 및 닫힘 시 원래 위치 포커스 복귀 ── */
  const MODAL_SELECTOR = '.overlay[role="dialog"], .overlay[aria-modal="true"], .g-rules-backdrop, .ms-viewer-backdrop, .ap-viewer-backdrop';
  const FOCUSABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])'
  ].join(',');

  function _isModalVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.classList.contains('hidden')) return false;
    const cs = window.getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden';
  }

  function _getFocusableInside(container) {
    if (!container) return [];
    return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter((el) => {
      if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return false;
      if (el.closest('.hidden')) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && el.offsetParent !== null;
    });
  }

  function initModalFocusManager() {
    const stack = [];
    let pendingTrigger = null;

    const focusModalStart = (modal) => {
      if (!_isModalVisible(modal)) return;
      if (document.activeElement && modal.contains(document.activeElement)) return;
      const focusables = _getFocusableInside(modal);
      const target = focusables[0] || modal;
      if (target && typeof target.focus === 'function') {
        try { target.focus(); } catch (err) { console.warn('[A11y] modal focus warn:', err); }
      }
    };

    const sync = (explicitTrigger) => {
      const visibleModals = Array.from(document.querySelectorAll(MODAL_SELECTOR)).filter(_isModalVisible);
      const visibleSet = new Set(visibleModals);

      // 닫힌 모달을 스택에서 제거하고 가장 최근에 열린 모달의 트리거로 포커스 복귀
      let restoreCandidate = null;
      for (let i = stack.length - 1; i >= 0; i--) {
        if (!visibleSet.has(stack[i].modal)) {
          const [removed] = stack.splice(i, 1);
          if (!restoreCandidate && removed.prevFocus) restoreCandidate = removed.prevFocus;
        }
      }

      // 새로 열린 모달을 스택에 추가
      let newlyOpened = null;
      visibleModals.forEach((modal) => {
        if (stack.some((entry) => entry.modal === modal)) return;
        const rawPrev = explicitTrigger || pendingTrigger || document.activeElement;
        const prevFocus = (rawPrev && rawPrev !== document.body && !modal.contains(rawPrev)) ? rawPrev : null;
        if (!modal.hasAttribute('tabindex')) modal.setAttribute('tabindex', '-1');
        stack.push({ modal, prevFocus });
        newlyOpened = modal;
      });
      pendingTrigger = null;

      if (newlyOpened) {
        requestAnimationFrame(() => focusModalStart(newlyOpened));
        return;
      }

      if (restoreCandidate) {
        if (stack.length > 0) {
          focusModalStart(stack[stack.length - 1].modal);
        } else if (restoreCandidate.isConnected && restoreCandidate.offsetParent !== null && typeof restoreCandidate.focus === 'function') {
          try { restoreCandidate.focus(); } catch (err) { console.warn('[A11y] focus restore warn:', err); }
        }
      }
    };

    const scheduleSync = () => {
      queueMicrotask(() => sync());
      requestAnimationFrame(() => sync());
    };

    // 클릭·키보드 입력 직전 트리거를 기록하고 처리 후 모달 열림/닫힘 동기화
    document.addEventListener('pointerdown', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('button, a, [role="button"], [tabindex]') : null;
      if (btn && !btn.closest(MODAL_SELECTOR)) pendingTrigger = btn;
    }, true);

    document.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('button, a, [role="button"], [tabindex]') : null;
      if (btn && !btn.closest(MODAL_SELECTOR)) pendingTrigger = btn;
      scheduleSync();
    }, true);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        sync();
        if (stack.length === 0) return;
        const modal = stack[stack.length - 1].modal;
        const focusables = _getFocusableInside(modal);
        if (focusables.length === 0) {
          e.preventDefault();
          try { modal.focus(); } catch (err) { console.warn('[A11y] trap focus warn:', err); }
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const cur = document.activeElement;
        if (e.shiftKey) {
          if (!modal.contains(cur) || cur === first || cur === modal) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (!modal.contains(cur) || cur === last) {
            e.preventDefault();
            first.focus();
          }
        }
        return;
      }

      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
        if (e.key !== 'Escape' && document.activeElement && !document.activeElement.closest(MODAL_SELECTOR)) {
          pendingTrigger = document.activeElement;
        }
        scheduleSync();
      }
    }, true);

    window.GachiModalFocus = { sync };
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
    initModalFocusManager();
    _subscribeBridge();
    navigate('rooms');
  }

  window.AppRouter = {
    navigate,
    openSetupModal,
    closeSetupModal,
    toggleChatDrawer,
    filterGamesByPlayerCount
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
