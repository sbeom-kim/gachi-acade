/**
 * ui-bridge.js — GachiArcade v5.0 Core <-> UI Single State & Event Bus
 * - Replaces MutationObserver DOM patching with explicit, typed events.
 * - Zero direct DOM manipulation inside this module (pure & Node-testable).
 * - Error-isolated listener execution + snapshot-safe unsubscribe.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.UIBridge = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const KNOWN_EVENTS = Object.freeze([
    'viewport:changed',
    'nav:changed',
    'screen:changed',
    'profile:updated',
    'rooms:updated',
    'users:updated',
    'friends:updated',
    'room:stateChanged',
    'game:stateChanged',
    'chat:message',
    'shop:updated',
    'ui:toast'
  ]);

  const STATE_KEY_BY_EVENT = Object.freeze({
    'viewport:changed': 'viewport',
    'nav:changed': 'nav',
    'screen:changed': 'screen',
    'profile:updated': 'profile',
    'rooms:updated': 'rooms',
    'users:updated': 'users',
    'friends:updated': 'friends',
    'room:stateChanged': 'room',
    'game:stateChanged': 'game',
    'shop:updated': 'shop'
  });

  function createBridge(options) {
    const opts = options || {};
    const logger = opts.logger || (typeof console !== 'undefined' ? console : { warn() {}, error() {} });
    const _listeners = new Map();
    const _actions = new Map();
    const _state = {
      viewport: null,
      nav: { page: 'rooms' },
      screen: { screen: 'home' },
      profile: null,
      rooms: [],
      users: [],
      friends: { friends: [], requests: [], onlineCount: 0 },
      room: null,
      game: null,
      shop: null
    };

    function _cloneValue(val) {
      if (val === null || val === undefined) return val;
      if (Array.isArray(val)) return val.map((item) => (item && typeof item === 'object' ? { ...item } : item));
      if (typeof val === 'object') return { ...val };
      return val;
    }

    function on(eventName, handler) {
      if (typeof eventName !== 'string' || !eventName || typeof handler !== 'function') {
        return () => {};
      }
      let set = _listeners.get(eventName);
      if (!set) {
        set = new Set();
        _listeners.set(eventName, set);
      }
      set.add(handler);
      return () => {
        const cur = _listeners.get(eventName);
        if (cur) {
          cur.delete(handler);
          if (cur.size === 0) _listeners.delete(eventName);
        }
      };
    }

    function once(eventName, handler) {
      if (typeof handler !== 'function') return () => {};
      const off = on(eventName, (payload) => {
        off();
        handler(payload);
      });
      return off;
    }

    function emit(eventName, payload) {
      if (typeof eventName !== 'string' || !eventName) return;
      const stateKey = STATE_KEY_BY_EVENT[eventName];
      if (stateKey) {
        _state[stateKey] = _cloneValue(payload);
      }
      const set = _listeners.get(eventName);
      if (!set || set.size === 0) return;

      // Snapshot iteration so unsubscribe inside handler never skips siblings
      const handlers = Array.from(set);
      for (let i = 0; i < handlers.length; i++) {
        try {
          handlers[i](payload);
        } catch (err) {
          logger.error(`[UIBridge] listener error on "${eventName}":`, err);
        }
      }
    }

    function getState(key) {
      if (key) return _cloneValue(_state[key]);
      const out = {};
      Object.keys(_state).forEach((k) => {
        out[k] = _cloneValue(_state[k]);
      });
      return out;
    }

    function registerAction(name, fn) {
      if (typeof name !== 'string' || !name || typeof fn !== 'function') return false;
      _actions.set(name, fn);
      return true;
    }

    function registerActions(map) {
      if (!map || typeof map !== 'object') return 0;
      let count = 0;
      Object.keys(map).forEach((name) => {
        if (registerAction(name, map[name])) count++;
      });
      return count;
    }

    function dispatch(name, payload) {
      const fn = _actions.get(name);
      if (!fn) {
        logger.warn(`[UIBridge] action "${name}" dispatched before handler registration.`);
        return undefined;
      }
      try {
        return fn(payload);
      } catch (err) {
        logger.error(`[UIBridge] action error in "${name}":`, err);
        return undefined;
      }
    }

    function reset() {
      _listeners.clear();
      _actions.clear();
      _state.viewport = null;
      _state.nav = { page: 'rooms' };
      _state.screen = { screen: 'home' };
      _state.profile = null;
      _state.rooms = [];
      _state.users = [];
      _state.friends = { friends: [], requests: [], onlineCount: 0 };
      _state.room = null;
      _state.game = null;
      _state.shop = null;
    }

    return {
      KNOWN_EVENTS,
      on,
      once,
      emit,
      getState,
      registerAction,
      registerActions,
      dispatch,
      reset,

      // Typed convenience action wrappers
      navigate: (page) => dispatch('navigate', page),
      openSetup: (opts2) => dispatch('openSetup', opts2 || { mode: 'create' }),
      joinRoom: (code) => dispatch('joinRoom', String(code || '')),
      createRoom: (opts2) => dispatch('createRoom', opts2 || {}),
      selectRoomGame: (gameKey) => dispatch('selectRoomGame', String(gameKey || '')),
      toggleReady: () => dispatch('toggleReady'),
      startGame: () => dispatch('startGame'),
      toggleSpectate: () => dispatch('toggleSpectate'),
      leaveRoom: () => dispatch('leaveRoom'),
      sendChat: (scope, text) => dispatch('sendChat', { scope, text }),
      sendEmoji: (scope, emoji) => dispatch('sendEmoji', { scope, emoji }),
      openModal: (name, payload) => dispatch('openModal', { name, payload }),
      closeModal: (name) => dispatch('closeModal', { name }),
      shopBuy: (type, id) => dispatch('shopBuy', { type, id }),
      shopEquip: (type, id) => dispatch('shopEquip', { type, id }),
      shopPreviewFx: (effectKey) => dispatch('shopPreviewFx', effectKey),
      addDevBot: () => dispatch('addDevBot'),
      kickDevBot: (botId) => dispatch('kickDevBot', botId),
      toast: (message, tone, durationMs) =>
        emit('ui:toast', { message: String(message || ''), tone: tone || 'info', durationMs: durationMs || 2800 })
    };
  }

  const instance = createBridge();
  instance.createBridge = createBridge;
  return instance;
});
