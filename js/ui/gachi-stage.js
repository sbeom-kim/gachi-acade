/**
 * gachi-stage.js — 가치아케이드 공통 게임 부품 (사람 줄, 아바타 카드 무늬, 헤더, 채팅 로그, 규칙 시트)
 */
(() => {
  'use strict';

  const LIGHT_PROFILE_CARDS = new Set([
    'rainbow',
    'cloud-sky',
    'check-gingham',
    'polka-mint',
    'butter-cream',
    'peach-cloud',
    'confetti-party',
    'cherry-berry',
    'royal-gold'
  ]);

  function escapeHtml(str) {
    if (window.ArcadeSanitize && typeof window.ArcadeSanitize.escapeHtml === 'function') {
      return window.ArcadeSanitize.escapeHtml(str);
    }
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeHex(color, fallback) {
    const raw = String(color || '').trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(raw)) return raw;
    return fallback || '#6b6f74';
  }

  function safeIcon(icon) {
    if (window.ArcadeSanitize && typeof window.ArcadeSanitize.avatarIcon === 'function') {
      return window.ArcadeSanitize.avatarIcon(icon, 'ga-avatar ga-av-dog');
    }
    const s = String(icon || '').trim();
    if (/^(?:ga-avatar ga-av-[a-z0-9-]{1,24}|fa-(?:solid|regular) fa-[a-z0-9-]{1,24})$/.test(s)) {
      return s;
    }
    return 'ga-avatar ga-av-dog';
  }

  function safeCardId(card) {
    const raw = String(card || '').trim();
    if (!raw || raw === 'default') return '';
    return /^[a-z0-9-]{1,32}$/.test(raw) ? raw : '';
  }

  function safeFrameClass(frame) {
    const raw = String(frame || '').trim().replace(/_/g, '-');
    if (!raw || raw === 'default' || raw === 'frame-default') return '';
    if (raw.startsWith('frame-')) return /^[a-z0-9-]{1,32}$/.test(raw) ? raw : '';
    return /^[a-z0-9-]{1,32}$/.test(raw) ? `frame-${raw}` : '';
  }

  /**
   * 상점에서 산 프로필 카드 무늬와 아바타 테두리를 얼굴 칸(.av)에 표시
   */
  function renderAvatar(player) {
    const p = player || {};
    const cardId = safeCardId(p.profileCard);
    const frameCls = safeFrameClass(p.avatarFrame);
    const iconClass = safeIcon(p.avatarIcon);
    const classes = ['av'];
    let styleAttr = '';

    if (cardId) {
      classes.push(`pcard-theme-${cardId}`);
      if (LIGHT_PROFILE_CARDS.has(cardId)) classes.push('av-light');
    } else {
      styleAttr = ` style="background-color:${safeHex(p.avatarColor, '#6b6f74')}"`;
    }
    if (frameCls) classes.push(frameCls);

    return `<span class="${classes.join(' ')}"${styleAttr}><i class="${escapeHtml(iconClass)}" aria-hidden="true"></i></span>`;
  }

  /**
   * 공통 사람 줄 (.seat > .pl)
   */
  function renderPlayerStrip({ player, nameOverride, subText, bigHtml, isTurn, isOut, extraClass }) {
    const p = player || {};
    const displayName = escapeHtml(nameOverride || p.name || '플레이어');
    const sub = escapeHtml(subText || '');
    const cls = ['pl'];
    if (isTurn) cls.push('on');
    if (isOut) cls.push('out');
    if (extraClass) cls.push(extraClass);
    const bigPart = bigHtml !== undefined && bigHtml !== null && bigHtml !== ''
      ? `<span class="big">${bigHtml}</span>`
      : '';
    return `<div class="seat"><div class="${cls.join(' ')}">${renderAvatar(p)}<div><b>${displayName}</b><span class="i">${sub}</span></div>${bigPart}</div></div>`;
  }

  /**
   * 현재 게임 스테이지(.g)의 잉크·바탕 토큰을 #screen-game에 동기화
   * (PC 우측 도킹 채팅 패널이 다크 모드와 무관하게 게임 톤과 일치하도록 유지)
   */
  function syncStageTheme(rootEl) {
    const screenGame = document.getElementById('screen-game');
    if (!screenGame || !rootEl) return;
    const cs = window.getComputedStyle(rootEl);
    const bg = cs.getPropertyValue('--bg').trim();
    const fg = cs.getPropertyValue('--fg').trim();
    const mute = cs.getPropertyValue('--mute').trim();
    const line = cs.getPropertyValue('--line').trim();
    const soft = cs.getPropertyValue('--soft').trim();
    if (bg) screenGame.style.setProperty('--g-bg', bg);
    if (fg) screenGame.style.setProperty('--g-fg', fg);
    if (mute) screenGame.style.setProperty('--g-mute', mute);
    if (line) screenGame.style.setProperty('--g-line', line);
    if (soft) screenGame.style.setProperty('--g-soft', soft);
  }

  /**
   * 헤더 버튼(규칙 / 채팅 / 나가기) 연결
   */
  function bindHeaderActions(rootEl, handlers) {
    if (!rootEl) return;
    syncStageTheme(rootEl);
    const h = handlers || {};
    const hd = rootEl.querySelector('header.hd');
    const rulesBtn = rootEl.querySelector('[data-gachi-act="rules"]');
    const chatBtn = rootEl.querySelector('[data-gachi-act="chat"]');
    const exitBtn = rootEl.querySelector('[data-gachi-act="exit"]');

    // 대기실(#btn-leave-room)과 동일한 "< 나가기" 스타일·좌측 상단 배치 및 Tab 순서 통일
    if (exitBtn) {
      if (!exitBtn.querySelector('.ga-lucide')) {
        exitBtn.innerHTML = '<svg class="ga-lucide" aria-hidden="true"><use href="assets/icons/lucide-sprite.svg#icon-chevron-left"></use></svg><span>나가기</span>';
      }
      if (!exitBtn.getAttribute('aria-label')) {
        exitBtn.setAttribute('aria-label', '대기실로 나가기');
      }
      if (hd && hd.firstElementChild !== exitBtn) {
        hd.prepend(exitBtn);
      }
    }

    // PC 좌측 레일 게임(B/W/타일 러미/요트)에 대기실과 동일한 "참가자" 헤더 + 구분선 추가
    const innerGrid = rootEl.querySelector('.in');
    const usesLeftRail = rootEl.classList.contains('B') ||
      rootEl.classList.contains('W') ||
      rootEl.classList.contains('tilerummy') ||
      rootEl.classList.contains('yacht');
    if (innerGrid && usesLeftRail && !innerGrid.querySelector('.g-rail-head')) {
      const railHead = document.createElement('div');
      railHead.className = 'g-rail-head';
      railHead.setAttribute('aria-hidden', 'true');
      railHead.innerHTML = '<span>참가자</span>';
      innerGrid.appendChild(railHead);
    }

    if (rulesBtn && typeof h.onRules === 'function') {
      rulesBtn.addEventListener('click', h.onRules);
    }
    if (chatBtn) {
      if (!chatBtn.querySelector('.ga-lucide')) {
        chatBtn.innerHTML = '<svg class="ga-lucide" aria-hidden="true"><use href="assets/icons/lucide-sprite.svg#icon-chat"></use></svg><span>채팅</span>';
      }
      if (!chatBtn.getAttribute('aria-label')) {
        chatBtn.setAttribute('aria-label', '채팅');
      }
      chatBtn.addEventListener('click', () => {
        if (typeof h.onChat === 'function') {
          h.onChat();
        } else if (window.App && typeof window.App.openGachiChat === 'function') {
          window.App.openGachiChat();
        }
      });
    }
    if (exitBtn) {
      exitBtn.addEventListener('click', () => {
        if (typeof h.onExit === 'function') {
          h.onExit();
        } else if (window.App && typeof window.App.requestExitGame === 'function') {
          window.App.requestExitGame();
        } else {
          const backBtn = document.getElementById('btn-back-to-room');
          if (backBtn) backBtn.click();
        }
      });
    }
  }

  /**
   * PC 하단 최근 채팅 1줄(.lg) 구독 및 클릭 시 채팅 열기
   */
  function mountChatLog(lgEl) {
    if (!lgEl) return () => {};
    const renderMsg = (entry) => {
      if (!lgEl) return;
      if (!entry || !entry.text) {
        lgEl.innerHTML = `<button type="button" class="lg-chat-btn" aria-label="채팅 열기">채팅</button>`;
      } else {
        lgEl.innerHTML = `<button type="button" class="lg-chat-btn" aria-label="채팅 열기"><b>${escapeHtml(entry.senderName || '플레이어')}</b> ${escapeHtml(entry.text)}</button>`;
      }
      const btn = lgEl.querySelector('.lg-chat-btn');
      if (btn) {
        btn.addEventListener('click', () => {
          if (window.App && typeof window.App.openGachiChat === 'function') {
            window.App.openGachiChat();
          }
        });
      }
    };

    const initial = (window.App && typeof window.App.getLastGameChat === 'function')
      ? window.App.getLastGameChat()
      : null;
    renderMsg(initial);

    const onChat = (e) => {
      if (e && e.detail && !e.detail.isSystem) {
        renderMsg(e.detail);
      }
    };
    window.addEventListener('gachi:game-chat', onChat);
    return () => {
      window.removeEventListener('gachi:game-chat', onChat);
    };
  }

  /**
   * 공용 규칙/족보표 모달 열기
   */
  function openRulesModal(rootEl, { id, title, sections }) {
    if (!rootEl) return;
    const modalId = id || 'gachi-rules-modal';
    let modal = rootEl.querySelector(`#${modalId}`);
    if (!modal) {
      modal = document.createElement('div');
      modal.id = modalId;
      modal.className = 'g-rules-backdrop hidden';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', title || '규칙');

      const bodyHtml = (sections || []).map((sec) => `
        <div class="g-rules-sec">
          <strong>${escapeHtml(sec.heading || '')}</strong>
          ${(sec.lines || []).map((line) => `<p>${escapeHtml(line)}</p>`).join('')}
        </div>
      `).join('');

      modal.innerHTML = `
        <div class="g-rules-card">
          <div class="g-rules-head">
            <h3>${escapeHtml(title || '규칙')}</h3>
            <button type="button" class="g-rules-close" data-rules-close>닫기</button>
          </div>
          <div class="g-rules-body">${bodyHtml}</div>
        </div>
      `;

      modal.addEventListener('click', (e) => {
        if (e.target === modal || e.target.closest('[data-rules-close]')) {
          modal.classList.add('hidden');
        }
      });
      rootEl.appendChild(modal);
    }
    modal.classList.remove('hidden');
  }

  window.GachiStage = {
    escapeHtml,
    renderAvatar,
    renderPlayerStrip,
    syncStageTheme,
    bindHeaderActions,
    mountChatLog,
    openRulesModal
  };
})();
