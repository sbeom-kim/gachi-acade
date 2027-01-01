/**
 * shell-desktop.js — GachiArcade v5.0 Dedicated Desktop Controller (961px+)
 * - Syncs Left Sidebar (#pc-sidebar), Lobby Header (#pc-lobby-head),
 *   Games live search/sort, Shop live preview strip, and In-Game Zen mode
 *   purely via UIBridge + GameCatalog (ZERO MutationObserver).
 * - Handles Desktop keyboard shortcuts: '/', '1'..'4', 'C', 'Z', 'Escape'.
 */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const Bridge = () => window.UIBridge;
  const Catalog = () => window.GameCatalog || window.GameCovers;
  const VP = () => window.ViewportMode;

  let _initialized = false;
  let _userToggledLobbyChat = false;
  let _userToggledGameChat = false;
  let _gamesQuery = '';
  let _gamesSort = 'default';
  let _gamesGenre = 'all';

  function _isDesktopViewport() {
    if (VP() && typeof VP().isDesktop === 'function') return VP().isDesktop();
    return window.innerWidth >= 961;
  }

  function _isEditableTarget(el) {
    if (VP() && typeof VP().isEditableElement === 'function') return VP().isEditableElement(el);
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
  }

  function _escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ── Left Sidebar Profile Sync (Unified Card Theme + Frame + Tier) ── */
  function _syncProfile(profile) {
    if (!profile) return;
    const card = $('pc-profile-btn');
    const avatar = $('pc-profile-avatar');
    const lvl = $('pc-profile-level');
    const name = $('pc-profile-name');
    const fill = $('pc-profile-exp-fill');

    if (card) {
      Array.from(card.classList).forEach((c) => {
        if (c.startsWith('pcard-theme-')) card.classList.remove(c);
      });
      if (profile.profileCardClass) card.classList.add(profile.profileCardClass);
      card.setAttribute('data-card-tone', profile.profileCardTone || 'auto');
    }
    if (avatar) {
      avatar.className = 'pc-profile-avatar' + (profile.avatarFrameClass ? ` ${profile.avatarFrameClass}` : '');
      avatar.innerHTML = `<i class="${_escapeHtml(profile.avatarIcon || 'ga-avatar ga-av-dog')}"></i>`;
      avatar.style.backgroundColor = profile.avatarColor || '';
    }
    if (lvl) {
      lvl.textContent = String(profile.level || 1);
      lvl.className = 'pc-profile-lvl' + (profile.levelTierClass ? ` ${profile.levelTierClass}` : '');
    }
    if (name) {
      name.textContent = profile.nickname || '익명';
      name.classList.toggle('nickname-rainbow', profile.nameColor === 'rainbow');
      name.style.color = profile.nameColor && profile.nameColor !== 'rainbow' ? profile.nameColor : '';
    }
    if (fill) {
      const pct = profile.expNext > 0 ? Math.max(0, Math.min(100, Math.round((profile.exp / profile.expNext) * 100))) : 0;
      fill.style.width = `${pct}%`;
    }

    _syncShopPreview(profile);
  }

  /* ── Shop Live Preview Strip (Matches Equipped Profile Card 1:1) ── */
  function _syncShopPreview(profile) {
    const p = profile || (Bridge() ? Bridge().getState('profile') : null);
    if (!p) return;
    const av = $('pc-shop-preview-avatar');
    const nm = $('pc-shop-preview-name');
    const bar = $('pc-shop-preview');
    const lbl = bar ? bar.querySelector('.pc-shop-preview-label') : null;
    if (bar) {
      Array.from(bar.classList).forEach((c) => {
        if (c.startsWith('pcard-theme-')) bar.classList.remove(c);
      });
      if (p.profileCardClass) bar.classList.add(p.profileCardClass);
      bar.setAttribute('data-card-tone', p.profileCardTone || 'auto');
    }
    if (av) {
      av.className = 'pc-profile-avatar' + (p.avatarFrameClass ? ` ${p.avatarFrameClass}` : '');
      av.innerHTML = `<i class="${_escapeHtml(p.avatarIcon || 'ga-avatar ga-av-dog')}"></i>`;
      av.style.backgroundColor = p.avatarColor || '';
    }
    if (nm) {
      nm.textContent = p.nickname || '익명';
      nm.className = 'pc-shop-preview-name';
      nm.classList.toggle('nickname-rainbow', p.nameColor === 'rainbow');
      nm.style.color = p.nameColor && p.nameColor !== 'rainbow' ? p.nameColor : '';
    }
    if (lbl) lbl.textContent = '착용 미리보기';
  }

  function _bindShopHoverPreview() {
    const grid = $('shop-items-grid');
    const bar = $('pc-shop-preview');
    if (!grid || !bar || grid.dataset.previewBound) return;
    grid.dataset.previewBound = '1';

    const applyCardPreview = (card) => {
      if (!card) return;
      const type = card.getAttribute('data-shop-type');
      const nameEl = card.querySelector('.shop-item-name');
      const lbl = bar.querySelector('.pc-shop-preview-label');
      const previewName = $('pc-shop-preview-name');
      const previewAvatar = $('pc-shop-preview-avatar');
      _syncShopPreview(null);
      if (lbl && nameEl) lbl.textContent = `미리보기: ${nameEl.textContent.trim()}`;

      if (type === 'profile_card') {
        const src = card.querySelector('.shop-card-preview');
        if (src) {
          src.classList.forEach((cls) => {
            if (cls.startsWith('pcard-theme-')) bar.classList.add(cls);
          });
          bar.setAttribute('data-card-tone', src.getAttribute('data-card-tone') || 'auto');
        }
      } else if (type === 'nickname' && previewName) {
        const src = card.querySelector('.shop-color-preview-text');
        if (src) {
          previewName.classList.toggle('nickname-rainbow', src.classList.contains('nickname-rainbow'));
          previewName.style.color = src.classList.contains('nickname-rainbow') ? '' : (src.style.color || '');
        }
      } else if (type === 'avatar_frame' && previewAvatar) {
        const src = card.querySelector('.shop-frame-preview .user-avatar');
        if (src) {
          src.classList.forEach((cls) => {
            if (cls !== 'user-avatar') previewAvatar.classList.add(cls);
          });
        }
      }
    };

    grid.addEventListener('pointerenter', (e) => {
      const card = e.target.closest('.shop-item-card');
      if (card) applyCardPreview(card);
    }, true);
    grid.addEventListener('click', (e) => {
      const card = e.target.closest('.shop-item-card');
      if (card) applyCardPreview(card);
    });
    grid.addEventListener('focusin', (e) => {
      const card = e.target.closest('.shop-item-card');
      if (card) applyCardPreview(card);
    });
    grid.addEventListener('mouseleave', () => _syncShopPreview(null));
    grid.addEventListener('focusout', (e) => {
      if (!grid.contains(e.relatedTarget)) _syncShopPreview(null);
    });
  }

  /* ── Nav Active State Sync ── */
  function _syncNav(page) {
    document.querySelectorAll('.pc-nav-btn[data-nav]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-nav') === page);
    });
  }

  /* ── Friends Online / Request Badge ── */
  function _syncFriendsBadge(data) {
    const badge = $('pc-friends-badge');
    if (!badge || !data) return;
    const reqCount = Array.isArray(data.requests) ? data.requests.length : 0;
    const onlineCount = Number(data.onlineCount) || 0;
    if (reqCount > 0) {
      badge.textContent = reqCount > 99 ? '99+' : String(reqCount);
      badge.classList.add('is-alert');
      badge.classList.remove('hidden');
    } else if (onlineCount > 0) {
      badge.textContent = onlineCount > 99 ? '99+' : String(onlineCount);
      badge.classList.remove('is-alert');
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  /* ── Lobby Room Count Sync (hide 0 for cleaner header) ── */
  function _syncRoomCount(rooms) {
    const el = $('pc-rooms-count');
    if (!el) return;
    const n = Array.isArray(rooms) ? rooms.length : 0;
    el.textContent = n > 0 ? `${n}` : '';
    el.classList.toggle('is-zero', n === 0);
  }

  /* ── Lobby Chat Drawer State (Direct toggle, zero hidden-button indirection) ── */
  function _syncChatButtonState() {
    const drawer = $('lobby-chat-card');
    const btn = $('btn-pc-toggle-chat');
    if (!btn || !drawer) return;
    const open = drawer.classList.contains('is-open');
    btn.classList.toggle('active', open);
    btn.setAttribute('aria-pressed', open ? 'true' : 'false');
    if (open) {
      const dot = $('pc-chat-unread-dot');
      if (dot) dot.classList.add('hidden');
      const legacyBadge = $('lobby-mobile-chat-badge');
      if (legacyBadge) legacyBadge.classList.add('hidden');
      const msg = $('lobby-chat-messages');
      if (msg) requestAnimationFrame(() => { msg.scrollTop = msg.scrollHeight; });
    }
  }

  function _toggleLobbyChat(forceOpen) {
    const drawer = $('lobby-chat-card');
    if (!drawer) return;
    _userToggledLobbyChat = true;
    const next = typeof forceOpen === 'boolean' ? forceOpen : !drawer.classList.contains('is-open');
    drawer.classList.toggle('is-open', next);
    const chatBd = $('lobby-mobile-chat-backdrop');
    if (chatBd) chatBd.classList.add('hidden');
    _syncChatButtonState();
  }

  function _applyDefaultChatVisibility() {
    if (!_isDesktopViewport()) return;
    const drawer = $('lobby-chat-card');
    if (drawer && !_userToggledLobbyChat) {
      // Open PC global lobby chat by default until the user explicitly toggles it off
      drawer.classList.add('is-open');
      _syncChatButtonState();
    }
    const gScreen = $('screen-game');
    if (gScreen && !_userToggledGameChat && gScreen.classList.contains('active')) {
      gScreen.classList.toggle('chat-minimized', window.innerWidth < 1280);
    }
  }

  /* ── Games Tab Live Search & Sort (via GameCatalog.filter) ── */
  function _renderFilteredGamesGrid() {
    const grid = $('hub-games-grid');
    const gc = Catalog();
    if (!grid || !gc || typeof gc.filter !== 'function') return;

    const items = gc.filter({
      genre: _gamesGenre,
      query: _gamesQuery,
      sort: _gamesSort
    });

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

  /* ── Zen Mode Helper ── */
  function _toggleZenMode() {
    const gScreen = $('screen-game');
    if (!gScreen || !gScreen.classList.contains('active')) return;
    const collapsed = gScreen.classList.toggle('rail-collapsed');
    const btn = $('btn-pc-zen-toggle');
    if (btn) {
      btn.classList.toggle('active', collapsed);
      btn.setAttribute('aria-pressed', collapsed ? 'true' : 'false');
    }
  }

  /* ── Desktop Keyboard Shortcuts ── */
  function _initShortcuts() {
    document.addEventListener('keydown', (e) => {
      if (!_isDesktopViewport()) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (_isEditableTarget(document.activeElement)) return;

      const homeActive = $('screen-home') && $('screen-home').classList.contains('active');
      const gameActive = $('screen-game') && $('screen-game').classList.contains('active');
      const openModal = document.querySelector('.overlay:not(.hidden)');

      if (e.key === '/') {
        const pickerOpen = $('game-picker-modal') && !$('game-picker-modal').classList.contains('hidden');
        const target = pickerOpen
          ? $('input-picker-search')
          : (homeActive && $('page-games') && $('page-games').classList.contains('active')
              ? $('pc-games-search')
              : null);
        if (target) {
          e.preventDefault();
          target.focus();
          target.select();
        }
        return;
      }

      if (openModal) return;

      if (homeActive && ['1', '2', '3', '4'].includes(e.key)) {
        const map = { '1': 'rooms', '2': 'games', '3': 'shop', '4': 'people' };
        if (window.AppRouter && typeof window.AppRouter.navigate === 'function') {
          window.AppRouter.navigate(map[e.key]);
        }
        return;
      }

      if (e.key === 'c' || e.key === 'C') {
        if (homeActive) {
          _toggleLobbyChat();
        } else if (gameActive) {
          _userToggledGameChat = true;
          const gScreen = $('screen-game');
          if (gScreen) {
            gScreen.classList.remove('rail-collapsed');
            gScreen.classList.toggle('chat-minimized');
          }
        }
        return;
      }

      if ((e.key === 'z' || e.key === 'Z') && gameActive) {
        _toggleZenMode();
      }
    });
  }

  function _bindControls() {
    const createBtn = $('btn-pc-create-room');
    if (createBtn) {
      createBtn.addEventListener('click', () => {
        if (Bridge()) Bridge().openSetup({ mode: 'create' });
      });
    }

    const profBtn = $('pc-profile-btn');
    if (profBtn) {
      profBtn.addEventListener('click', () => {
        if (Bridge()) Bridge().openModal('profile');
      });
    }

    const settingsBtn = $('btn-pc-open-settings');
    if (settingsBtn) {
      settingsBtn.addEventListener('click', () => {
        if (Bridge()) Bridge().openModal('settings');
      });
    }

    const chatBtn = $('btn-pc-toggle-chat');
    if (chatBtn) {
      chatBtn.addEventListener('click', () => _toggleLobbyChat());
    }

    const closeChatBtn = $('btn-close-lobby-mobile-chat');
    if (closeChatBtn) {
      closeChatBtn.addEventListener('click', () => {
        if (_isDesktopViewport()) _toggleLobbyChat(false);
        else requestAnimationFrame(_syncChatButtonState);
      });
    }

    const legacyChatBtn = $('btn-toggle-chat-drawer');
    if (legacyChatBtn) {
      legacyChatBtn.addEventListener('click', () => {
        requestAnimationFrame(_syncChatButtonState);
      });
    }

    const qForm = $('pc-quick-join-form');
    const qInput = $('pc-quick-join-input');
    if (qInput) {
      qInput.addEventListener('input', () => {
        qInput.value = (qInput.value || '').replace(/\D/g, '').slice(0, 4);
      });
    }
    if (qForm && qInput) {
      qForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const code = (qInput.value || '').replace(/\D/g, '').slice(0, 4);
        if (code.length !== 4) {
          if (Bridge()) Bridge().openSetup({ mode: 'join' });
          return;
        }
        if (Bridge()) Bridge().joinRoom(code);
        qInput.value = '';
      });
    }

    // Games tab search & sort
    const searchInput = $('pc-games-search');
    const sortSelect = $('pc-games-sort');
    const genreTabs = $('hub-genre-tabs');
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        _gamesQuery = searchInput.value || '';
        _renderFilteredGamesGrid();
      });
    }
    if (sortSelect) {
      sortSelect.addEventListener('change', () => {
        _gamesSort = sortSelect.value || 'default';
        _renderFilteredGamesGrid();
      });
    }
    if (genreTabs) {
      genreTabs.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-genre]');
        if (!btn) return;
        _gamesGenre = btn.getAttribute('data-genre') || 'all';
        if (_isDesktopViewport() && (_gamesQuery || _gamesSort !== 'default')) {
          _renderFilteredGamesGrid();
        }
      });
    }

    const zenBtn = $('btn-pc-zen-toggle');
    if (zenBtn) {
      zenBtn.addEventListener('click', _toggleZenMode);
    }

    const minChat = $('btn-min-game-chat');
    if (minChat) {
      minChat.addEventListener('click', () => { _userToggledGameChat = true; });
    }
    _bindShopHoverPreview();
  }

  function _subscribeBridge() {
    const b = Bridge();
    if (!b) return;
    b.on('profile:updated', _syncProfile);
    b.on('nav:changed', (payload) => {
      if (payload && payload.page) _syncNav(payload.page);
    });
    b.on('friends:updated', _syncFriendsBadge);
    b.on('rooms:updated', _syncRoomCount);
    b.on('shop:updated', () => _syncShopPreview(null));
    b.on('screen:changed', (payload) => {
      if (payload && payload.screen === 'home') {
        _applyDefaultChatVisibility();
      } else if (payload && payload.screen === 'game') {
        const gScreen = $('screen-game');
        const zenBtn = $('btn-pc-zen-toggle');
        if (gScreen && zenBtn) zenBtn.classList.toggle('active', gScreen.classList.contains('rail-collapsed'));
        _applyDefaultChatVisibility();
      }
    });
    b.on('chat:message', (msg) => {
      if (!msg || msg.scope !== 'lobby' || msg.isMe) return;
      const drawer = $('lobby-chat-card');
      const dot = $('pc-chat-unread-dot');
      if (drawer && dot && !drawer.classList.contains('is-open')) {
        dot.classList.remove('hidden');
      }
    });

    // Hydrate initial cached state if app.js emitted before this script ran
    const initProf = b.getState('profile');
    if (initProf) _syncProfile(initProf);
    const initFriends = b.getState('friends');
    if (initFriends) _syncFriendsBadge(initFriends);
    const initRooms = b.getState('rooms');
    if (initRooms) _syncRoomCount(initRooms);
    const initNav = b.getState('nav');
    if (initNav && initNav.page) _syncNav(initNav.page);
  }

  function init() {
    if (_initialized) return;
    _initialized = true;
    _bindControls();
    _initShortcuts();
    _subscribeBridge();
    _applyDefaultChatVisibility();

    if (VP() && typeof VP().subscribe === 'function') {
      VP().subscribe(_applyDefaultChatVisibility);
    } else {
      window.addEventListener('resize', _applyDefaultChatVisibility, { passive: true });
    }
  }

  window.ShellDesktop = { init, toggleZenMode: _toggleZenMode, syncChatButtonState: _syncChatButtonState };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
