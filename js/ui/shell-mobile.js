/**
 * shell-mobile.js — GachiArcade v6.1 Friends Tab (접속 중·열린 방 / 내 친구 / 받은 신청) & Sheet Gestures
 * - 친구 목록·받은 신청에 프로필 카드(pcard-theme-*)와 아바타 테두리(aframe-*) 표시
 * - 모바일·PC 공통 친구 탭 세그먼트 전환 및 바텀시트 스와이프 닫기
 */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const Bridge = () => window.UIBridge;
  const VP = () => window.ViewportMode;

  let _initialized = false;
  let _peopleTab = 'online';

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

  function _safeCardClass(card) {
    const raw = String(card || '').trim();
    if (!raw || raw === 'default') return '';
    return /^[a-z0-9-]{1,32}$/.test(raw) ? `pcard-theme-${raw}` : '';
  }

  function _safeFrameClass(frame) {
    const raw = String(frame || '').trim().replace(/_/g, '-');
    if (!raw || raw === 'default' || raw === 'frame-default') return '';
    if (raw.startsWith('frame-')) return /^[a-z0-9-]{1,32}$/.test(raw) ? raw : '';
    return /^[a-z0-9-]{1,32}$/.test(raw) ? `frame-${raw}` : '';
  }

  /* ── Friends / Requests 3-Segment Tabs (프로필 카드 + 아바타 테두리 포함) ── */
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
        friendsListEl.innerHTML = friends.map((f) => {
          const statusLabel = f.statusText || (f.isOnline ? '로비에 있어요' : '오프라인');
          const cardCls = f.profileCardClass || _safeCardClass(f.profileCard);
          const cardTone = f.profileCardTone || 'auto';
          const frameCls = f.avatarFrameClass || _safeFrameClass(f.avatarFrame);
          return `
          <div class="ga-row ${cardCls}" data-card-tone="${_escapeHtml(cardTone)}">
            <div class="ga-row-leading">
              <div class="ga-avatar sm ${frameCls}" style="background-color:${_escapeHtml(f.avatarColor || '#00875a')};"><i class="${_escapeHtml(f.avatarIcon || 'ga-avatar ga-av-dog')}"></i></div>
            </div>
            <div class="ga-row-content">
              <span class="ga-row-title">${_escapeHtml(f.name || '플레이어')}</span>
              <span class="ga-row-meta">Lv.${Number(f.level) || 1} · ${_escapeHtml(statusLabel)}</span>
            </div>
            <div class="ga-row-trailing">
              <button type="button" class="ga-btn ga-btn-secondary ga-btn-sm" data-mob-open-friends="list">관리</button>
            </div>
          </div>
        `;
        }).join('');
      }
    }

    if (reqListEl) {
      if (requests.length === 0) {
        reqListEl.innerHTML = `<div class="ga-empty-inline"><span>받은 친구 신청이 없어요.</span></div>`;
      } else {
        reqListEl.innerHTML = requests.map((r) => {
          const reqColor = r.fromAvatarColor || r.avatarColor || '#00875a';
          const reqIcon = r.fromAvatarIcon || r.avatarIcon || 'ga-avatar ga-av-dog';
          const reqLevel = Number(r.fromLevel || r.level);
          const reqMeta = Number.isFinite(reqLevel) && reqLevel >= 1 ? `Lv.${reqLevel} · 친구 신청` : '친구 신청';
          const cardCls = r.fromProfileCardClass || _safeCardClass(r.fromProfileCard || r.profileCard);
          const cardTone = r.fromProfileCardTone || 'auto';
          const frameCls = r.fromAvatarFrameClass || _safeFrameClass(r.fromAvatarFrame || r.avatarFrame);
          return `
          <div class="ga-row ${cardCls}" data-card-tone="${_escapeHtml(cardTone)}">
            <div class="ga-row-leading">
              <div class="ga-avatar sm ${frameCls}" style="background-color:${_escapeHtml(reqColor)};"><i class="${_escapeHtml(reqIcon)}"></i></div>
            </div>
            <div class="ga-row-content">
              <span class="ga-row-title">${_escapeHtml(r.fromName || r.name || '플레이어')}</span>
              <span class="ga-row-meta">${_escapeHtml(reqMeta)}</span>
            </div>
            <div class="ga-row-trailing">
              <button type="button" class="ga-btn ga-btn-primary ga-btn-sm" data-mob-open-friends="requests">확인</button>
            </div>
          </div>
        `;
        }).join('');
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
    const onlinePane = $('mob-pane-online');
    const friendsPane = $('mob-pane-friends');
    const reqPane = $('mob-pane-requests');
    if (onlinePane) onlinePane.classList.toggle('active', tab === 'online');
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

  function _subscribeBridge() {
    const b = Bridge();
    if (!b) return;
    b.on('friends:updated', _renderMobileFriendsSnapshot);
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
    _switchPeopleTab('online');
  }

  window.ShellMobile = { init, switchPeopleTab: _switchPeopleTab };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
