/**
 * shell-desktop.js — GachiArcade v6.1 Desktop Controller
 * - 상단 메뉴 + 기본 닫힘 전체 채팅 + 코드 입장 폼 + 상점 미리보기 + 단축키
 */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const Bridge = () => window.UIBridge;
  const VP = () => window.ViewportMode;

  let _initialized = false;
  let _userToggledGameChat = false;

  function _isDesktopViewport() {
    if (VP() && typeof VP().isDesktop === 'function') return VP().isDesktop();
    return window.innerWidth >= 761;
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

  /* ── Lobby Room Count Sync ── */
  function _syncRoomCount(rooms) {
    const el = $('pc-rooms-count');
    if (!el) return;
    const n = Array.isArray(rooms) ? rooms.length : 0;
    el.textContent = n > 0 ? `${n}개` : '';
    el.classList.toggle('is-zero', n === 0);
  }

  /* ── Chat Button State (채팅은 기본 닫힘!) ── */
  function _syncChatButtonState() {
    const drawer = $('lobby-chat-card');
    const btn = $('btn-toggle-chat-drawer');
    if (!btn || !drawer) return;
    const open = drawer.classList.contains('is-open');
    btn.classList.toggle('active', open);
    btn.setAttribute('aria-pressed', open ? 'true' : 'false');
  }

  function _applyDefaultGameChatVisibility() {
    if (!_isDesktopViewport()) return;
    const gScreen = $('screen-game');
    if (gScreen && !gScreen.classList.contains('is-gachi-stage') && !_userToggledGameChat && gScreen.classList.contains('active')) {
      gScreen.classList.toggle('chat-minimized', window.innerWidth < 1280);
    }
  }

  /* ── Zen Mode Helper (legacy non-v6 games) ── */
  function _toggleZenMode() {
    const gScreen = $('screen-game');
    if (!gScreen || !gScreen.classList.contains('active') || gScreen.classList.contains('is-gachi-stage')) return;
    const collapsed = gScreen.classList.toggle('rail-collapsed');
    const btn = $('btn-pc-zen-toggle');
    if (btn) {
      btn.classList.toggle('active', collapsed);
      btn.setAttribute('aria-pressed', collapsed ? 'true' : 'false');
    }
  }

  function _initShortcuts() {
    document.addEventListener('keydown', (e) => {
      if (!_isDesktopViewport()) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (_isEditableTarget(document.activeElement)) return;

      const homeActive = $('screen-home') && $('screen-home').classList.contains('active');
      const gameActive = $('screen-game') && $('screen-game').classList.contains('active');
      const openModal = document.querySelector('.overlay:not(.hidden)');
      if (openModal) return;

      if (homeActive && ['1', '2', '3'].includes(e.key)) {
        const map = { '1': 'rooms', '2': 'shop', '3': 'people' };
        if (window.AppRouter && typeof window.AppRouter.navigate === 'function') {
          window.AppRouter.navigate(map[e.key]);
        }
        return;
      }

      if (e.key === 'c' || e.key === 'C') {
        if (homeActive && window.AppRouter && typeof window.AppRouter.toggleChatDrawer === 'function') {
          window.AppRouter.toggleChatDrawer();
        } else if (gameActive) {
          const gScreen = $('screen-game');
          if (gScreen && gScreen.classList.contains('is-gachi-stage')) {
            if (window.App && typeof window.App.openGachiChat === 'function') window.App.openGachiChat();
          } else if (gScreen) {
            _userToggledGameChat = true;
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
          qInput.focus();
          return;
        }
        if (Bridge()) Bridge().joinRoom(code);
        qInput.value = '';
      });
    }

    const zenBtn = $('btn-pc-zen-toggle');
    if (zenBtn) zenBtn.addEventListener('click', _toggleZenMode);

    const minChat = $('btn-min-game-chat');
    if (minChat) minChat.addEventListener('click', () => { _userToggledGameChat = true; });

    _bindShopHoverPreview();
  }

  function _subscribeBridge() {
    const b = Bridge();
    if (!b) return;
    b.on('profile:updated', _syncShopPreview);
    b.on('rooms:updated', _syncRoomCount);
    b.on('shop:updated', () => _syncShopPreview(null));
    b.on('screen:changed', (payload) => {
      if (payload && payload.screen === 'game') {
        const gScreen = $('screen-game');
        const zenBtn = $('btn-pc-zen-toggle');
        if (gScreen && zenBtn) zenBtn.classList.toggle('active', gScreen.classList.contains('rail-collapsed'));
        _applyDefaultGameChatVisibility();
      }
    });

    const initProf = b.getState('profile');
    if (initProf) _syncShopPreview(initProf);
    const initRooms = b.getState('rooms');
    if (initRooms) _syncRoomCount(initRooms);
  }

  function init() {
    if (_initialized) return;
    _initialized = true;
    _bindControls();
    _initShortcuts();
    _subscribeBridge();
    _syncChatButtonState();
  }

  window.ShellDesktop = { init, toggleZenMode: _toggleZenMode, syncChatButtonState: _syncChatButtonState };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
