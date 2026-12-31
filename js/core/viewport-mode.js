/**
 * viewport-mode.js — GachiArcade v5.0 Core Viewport & Theme Resolver
 * - Single source of truth for:
 *     html[data-shell]  = "desktop" | "mobile"
 *     html[data-input]  = "mouse"   | "touch"
 *     html[data-orient] = "portrait" | "landscape"
 *     html[data-kb]     = "open"    | "closed"
 *     --vv-height       = live visual viewport height in px
 * - Zero dependency, safe to load in browser or test via Node/CommonJS.
 * - Does NOT mutate data-theme unless init({ manageTheme: true }) is passed,
 *   keeping v4.9.0 completely untouched during Phase 0.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ViewportMode = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const DESKTOP_MIN_WIDTH = 961;
  const LANDSCAPE_MAX_HEIGHT = 500;
  const KEYBOARD_DROP_THRESHOLD = 120;

  const ACCENT_MIGRATION_MAP = Object.freeze({
    classic: 'emerald',
    apple: 'emerald',
    emerald: 'emerald',
    blue: 'blue',
    purple: 'indigo',
    indigo: 'indigo',
    rose: 'coral',
    coral: 'coral',
    amber: 'amber'
  });

  /**
   * Pure computation helper (unit-testable without DOM).
   */
  function computeMode(metrics) {
    const width = Number(metrics.width) || 0;
    const height = Number(metrics.height) || 0;
    const vvHeight = Number(metrics.vvHeight) || height;
    const maxBaselineHeight = Number(metrics.maxBaselineHeight) || height;
    const isCoarsePointer = Boolean(metrics.isCoarsePointer);
    const hasEditableFocus = Boolean(metrics.hasEditableFocus);
    const isZoomed = Boolean(metrics.isZoomed);

    const shell = width >= DESKTOP_MIN_WIDTH ? 'desktop' : 'mobile';
    const input = isCoarsePointer ? 'touch' : 'mouse';
    const orient =
      width > height && (height <= LANDSCAPE_MAX_HEIGHT || vvHeight <= LANDSCAPE_MAX_HEIGHT)
        ? 'landscape'
        : (width > height ? 'landscape' : 'portrait');

    const heightDrop = maxBaselineHeight - vvHeight;
    const kbOpen =
      shell === 'mobile' &&
      !isZoomed &&
      hasEditableFocus &&
      heightDrop >= KEYBOARD_DROP_THRESHOLD;

    return {
      shell,
      input,
      orient,
      kbOpen,
      width,
      height,
      vvHeight
    };
  }

  function normalizeAccent(raw) {
    const key = String(raw || '').trim().toLowerCase();
    return ACCENT_MIGRATION_MAP[key] || 'emerald';
  }

  function normalizeThemePref(raw) {
    const key = String(raw || '').trim().toLowerCase();
    if (key === 'light' || key === 'dark' || key === 'system') return key;
    return 'system';
  }

  function resolveTheme(pref, prefersDark) {
    const safePref = normalizeThemePref(pref);
    if (safePref === 'light' || safePref === 'dark') return safePref;
    return prefersDark ? 'dark' : 'light';
  }

  function isEditableElement(el) {
    if (!el || typeof el.tagName !== 'string') return false;
    const tag = el.tagName.toUpperCase();
    if (tag === 'TEXTAREA') return true;
    if (tag === 'INPUT') {
      const type = String(el.type || 'text').toLowerCase();
      return !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'file', 'color'].includes(type);
    }
    return Boolean(el.isContentEditable);
  }

  let _state = {
    shell: 'desktop',
    input: 'mouse',
    orient: 'landscape',
    kbOpen: false,
    width: 1280,
    height: 720,
    vvHeight: 720
  };
  const _listeners = new Set();
  let _initialized = false;
  let _manageTheme = false;
  let _themePref = 'system';
  let _maxBaselineHeight = 0;
  let _lastOrientBucket = '';
  let _rafId = 0;
  let _cleanups = [];

  function _readMetrics() {
    const w = window.innerWidth || document.documentElement.clientWidth || 0;
    const h = window.innerHeight || document.documentElement.clientHeight || 0;
    const vv = window.visualViewport;
    const vvH = vv && typeof vv.height === 'number' ? Math.round(vv.height) : h;
    const isZoomed = Boolean(vv && typeof vv.scale === 'number' && vv.scale > 1.05);
    const orientBucket = w > h ? 'L' : 'P';
    const hasFocus = isEditableElement(document.activeElement);

    if (orientBucket !== _lastOrientBucket) {
      _lastOrientBucket = orientBucket;
      _maxBaselineHeight = Math.max(h, vvH);
    } else if (!hasFocus && !isZoomed) {
      // Track true resting viewport height when keyboard is closed and not zoomed
      _maxBaselineHeight = Math.max(_maxBaselineHeight, h, vvH);
    }

    const coarse =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse)').matches
        : false;

    return {
      width: w,
      height: h,
      vvHeight: vvH,
      maxBaselineHeight: _maxBaselineHeight || h,
      isCoarsePointer: coarse,
      hasEditableFocus: hasFocus,
      isZoomed
    };
  }

  function _applyToDom(next) {
    const root = document.documentElement;
    if (!root) return;
    root.setAttribute('data-shell', next.shell);
    root.setAttribute('data-input', next.input);
    root.setAttribute('data-orient', next.orient);
    root.setAttribute('data-kb', next.kbOpen ? 'open' : 'closed');
    root.style.setProperty('--vv-height', `${Math.max(0, next.vvHeight)}px`);
  }

  function _emit(next) {
    const snapshot = Object.freeze({ ...next });
    Array.from(_listeners).forEach((fn) => {
      try {
        fn(snapshot);
      } catch (err) {
        console.error('[ViewportMode] listener error:', err);
      }
    });
  }

  function _sync(forceEmit) {
    if (typeof window === 'undefined' || typeof document === 'undefined') return _state;
    const next = computeMode(_readMetrics());
    const changed =
      forceEmit ||
      next.shell !== _state.shell ||
      next.input !== _state.input ||
      next.orient !== _state.orient ||
      next.kbOpen !== _state.kbOpen ||
      Math.abs(next.vvHeight - _state.vvHeight) >= 2;

    _state = next;
    _applyToDom(next);
    if (changed) _emit(next);
    return _state;
  }

  function _scheduleSync() {
    if (typeof window === 'undefined' || _rafId) return;
    _rafId = window.requestAnimationFrame(() => {
      _rafId = 0;
      _sync(false);
    });
  }

  function _applyThemeFromPref() {
    if (!_manageTheme || typeof window === 'undefined' || typeof document === 'undefined') return;
    const prefersDark =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)').matches
        : false;
    const resolved = resolveTheme(_themePref, prefersDark);
    document.documentElement.setAttribute('data-theme', resolved);
    document.documentElement.setAttribute('data-theme-pref', _themePref);
  }

  function init(options) {
    if (typeof window === 'undefined' || typeof document === 'undefined') return _state;
    const opts = options || {};
    if (opts.manageTheme) {
      _manageTheme = true;
      _themePref = normalizeThemePref(opts.themePref || 'system');
      _applyThemeFromPref();
    }
    if (_initialized) return _sync(true);
    _initialized = true;

    const add = (target, event, handler, extra) => {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(event, handler, extra);
      _cleanups.push(() => target.removeEventListener(event, handler, extra));
    };

    add(window, 'resize', _scheduleSync, { passive: true });
    add(window, 'orientationchange', () => {
      _lastOrientBucket = '';
      _scheduleSync();
    }, { passive: true });
    add(document, 'focusin', _scheduleSync, true);
    add(document, 'focusout', () => {
      window.setTimeout(_scheduleSync, 120);
    }, true);

    if (window.visualViewport) {
      add(window.visualViewport, 'resize', _scheduleSync, { passive: true });
      add(window.visualViewport, 'scroll', _scheduleSync, { passive: true });
    }

    if (typeof window.matchMedia === 'function') {
      const darkMql = window.matchMedia('(prefers-color-scheme: dark)');
      const onDarkChange = () => _applyThemeFromPref();
      if (typeof darkMql.addEventListener === 'function') {
        darkMql.addEventListener('change', onDarkChange);
        _cleanups.push(() => darkMql.removeEventListener('change', onDarkChange));
      }
      const ptrMql = window.matchMedia('(pointer: coarse)');
      if (typeof ptrMql.addEventListener === 'function') {
        ptrMql.addEventListener('change', _scheduleSync);
        _cleanups.push(() => ptrMql.removeEventListener('change', _scheduleSync));
      }
    }

    return _sync(true);
  }

  function destroy() {
    if (_rafId && typeof window !== 'undefined') {
      window.cancelAnimationFrame(_rafId);
      _rafId = 0;
    }
    _cleanups.forEach((fn) => {
      try { fn(); } catch (_) { /* noop */ }
    });
    _cleanups = [];
    _initialized = false;
  }

  function setThemePref(pref) {
    _themePref = normalizeThemePref(pref);
    _manageTheme = true;
    _applyThemeFromPref();
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    _listeners.add(fn);
    return () => _listeners.delete(fn);
  }

  return {
    DESKTOP_MIN_WIDTH,
    LANDSCAPE_MAX_HEIGHT,
    KEYBOARD_DROP_THRESHOLD,
    computeMode,
    normalizeAccent,
    normalizeThemePref,
    resolveTheme,
    isEditableElement,
    init,
    destroy,
    subscribe,
    setThemePref,
    getState: () => Object.freeze({ ..._state }),
    isDesktop: () => _state.shell === 'desktop',
    isMobile: () => _state.shell === 'mobile',
    isTouch: () => _state.input === 'touch',
    isLandscape: () => _state.orient === 'landscape',
    isKeyboardOpen: () => _state.kbOpen
  };
});
