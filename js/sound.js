/**
 * sound.js - GachiArcade v5.6 V2 SFX & Lobby BGM Engine
 * - GachiArcade-V2 (169개 엄선 SFX + events.json null 무음 규칙) 100% 반영
 * - 한 동작 1회 재생 우선순위: 게임 전용음 > 성공·실패음 > 기본 클릭(tap)
 * - 공통음은 원본 음량 보존 (자동 정규화/컴프레서 부스팅 없음)
 * - 로비 BGM: assets/bgm/lobby.mp3 (32.00s 무음 갭 없는 루프 재생)
 */
const Sound = (() => {
  'use strict';

  const SFX_VER = '5.6.0';
  const SFX_BASE = 'assets/sfx/';
  const BGM_LOBBY_URL = `assets/bgm/lobby.mp3?v=${SFX_VER}`;
  const BGM_LOBBY_LOOP_END = 32.0;

  // GachiArcade-V2/events.json 매핑 (null은 반드시 무음 유지)
  const EVENTS = Object.freeze({
    'ui.click': 'tap',
    'ui.hover': null,
    'ui.confirm': 'done',
    'ui.cancel': null,
    'ui.open': null,
    'ui.close': null,
    'ui.tab': null,
    'ui.on': 'tap',
    'ui.off': 'tap',
    'ui.error': 'deny',
    'social.create': 'done',
    'social.enter': 'done',
    'social.exit': null,
    'social.join': 'notice',
    'social.leave': null,
    'social.ready': 'done',
    'social.unready': null,
    'social.all': 'notice',
    'chat.host': null,
    'chat.watch': null,
    'chat.send': null,
    'chat.receive': null,
    'chat.friend': null,
    'chat.invite': 'notice',
    'chat.drop': 'deny',
    'chat.back': 'done',
    'shop.enter': null,
    'shop.pick': null,
    'shop.buy': 'done',
    'shop.empty': 'deny',
    'shop.equip': null,
    'shop.remove': null,
    'shop.xp': null,
    'shop.level': null,
    'shop.badge': null,
    'shop.gift': null,
    'turn': 'notice',
    'clock.three': null,
    'clock.two': null,
    'clock.one': null,
    'clock.go': 'done',
    'clock.other': null,
    'clock.warn': 'notice',
    'clock.tick': null,
    'clock.timeout': 'deny',
    'result.logo': null,
    'result.start': 'done',
    'result.out': null,
    'result.round': null,
    'result.draw': null,
    'result.champ': 'done',
    'result.rank': null,
    'correct': 'done',
    'wrong': 'deny',
    'win': 'done',
    'lose': 'deny',
    'combo.x1': null,
    'combo.x2': null,
    'combo.x3': null,
    'combo.x4': null,
    'combo.x5': null,
    'combo.x6': null,
    'ui.click_2': null,
    'ui.click_3': null,
    'social.join_2': null,
    'social.join_3': null,
    'chat.receive_2': null,
    'chat.receive_3': null,
    'gomoku': 'gomoku',
    'stone.a': 'stone.a',
    'stone.b': 'stone.b',
    'stone.c': 'stone.c',
    'stone.pick': 'stone.pick',
    'stone.illegal': 'stone.illegal',
    'stone.five': 'stone.five',
    'chess.move': 'chess.move',
    'chess.take': 'chess.take',
    'chess.check': 'chess.check',
    'chess.mate': 'chess.mate',
    'chess.castle': 'chess.castle',
    'chess.promote': 'chess.promote',
    'chess.special': 'chess.special',
    'janggi.move': 'janggi.move',
    'janggi.capture': 'janggi.capture',
    'janggi.check': 'janggi.check',
    'janggi.reply': 'janggi.reply',
    'janggi.finish': 'janggi.finish',
    'janggi.flick': 'janggi.flick',
    'janggi.slide': 'janggi.slide',
    'collision': 'collision',
    'alk.light': 'alk.light',
    'alk.hard': 'alk.hard',
    'alk.chain': 'alk.chain',
    'alk.fall': 'alk.fall',
    'alk.pawn': 'alk.pawn',
    'alk.wall': 'alk.wall',
    'alk.invalid': 'alk.invalid',
    'alk.goal': 'alk.goal',
    'yut.shake': 'yut.shake',
    'yut.throw': 'yut.throw',
    'yut.land': 'yut.land',
    'yut.stack': 'yut.stack',
    'yut.catch': 'yut.catch',
    'yut.finish': 'yut.finish',
    'yutcall.do': 'yutcall.do',
    'yutcall.gae': 'yutcall.gae',
    'yutcall.geol': 'yutcall.geol',
    'yutcall.yut': 'yutcall.yut',
    'yutcall.mo': 'yutcall.mo',
    'yutcall.back': 'yutcall.back',
    'dice': 'dice',
    'yacht.shake': 'yacht.shake',
    'yacht.stop': 'yacht.stop',
    'yacht.hold': 'yacht.hold',
    'yacht.free': 'yacht.free',
    'yacht.score': 'yacht.score',
    'yacht.jackpot': 'yacht.jackpot',
    'cards.shuffle': 'cards.shuffle',
    'cards.deal': 'cards.deal',
    'cards.flip': 'cards.flip',
    'cards.slap': 'cards.slap',
    'cards.chips': 'cards.chips',
    'cards.fold': 'cards.fold',
    'cards.show': 'cards.show',
    'deal': 'deal',
    'blackjack.shuffle': 'blackjack.shuffle',
    'blackjack.hit': 'blackjack.hit',
    'blackjack.stand': 'blackjack.stand',
    'blackjack.bust': 'blackjack.bust',
    'blackjack.blackjack': 'blackjack.blackjack',
    'blackjack.chips': 'blackjack.chips',
    'tile.pick': 'tile.pick',
    'tile.sort': 'tile.sort',
    'tile.lay': 'tile.lay',
    'tile.clash': 'tile.clash',
    'tile.valid': 'tile.valid',
    'tile.invalid': 'tile.invalid',
    'color.draw': 'color.draw',
    'color.play': 'color.play',
    'color.reverse': 'color.reverse',
    'color.skip': 'color.skip',
    'color.attack': 'color.attack',
    'color.change': 'color.change',
    'color.last': 'color.last',
    'count.select': 'count.select',
    'count.add': 'count.add',
    'count.risk': 'count.risk',
    'count.end': 'count.end',
    'count.out': 'count.out',
    'word.send': 'word.send',
    'word.ok': 'word.ok',
    'word.unknown': 'word.unknown',
    'word.repeat': 'word.repeat',
    'word.long': 'word.long',
    'word.rush': 'word.rush',
    'type.a': 'type.a',
    'type.b': 'type.b',
    'type.c': 'type.c',
    'type.d': 'type.d',
    'type.e': 'type.e',
    'type.fix': 'type.fix',
    'typing.typo': 'typing.typo',
    'typing.line': 'typing.line',
    'typing.streak': 'typing.streak',
    'typing.goal': 'typing.goal',
    'draw.pencil': 'draw.pencil',
    'draw.erase': 'draw.erase',
    'draw.clear': 'draw.clear',
    'draw.paint': 'draw.paint',
    'draw.hint': 'draw.hint',
    'draw.answer': 'draw.answer',
    'quiz.ask': 'quiz.ask',
    'quiz.yes': 'quiz.yes',
    'quiz.no': 'quiz.no',
    'quiz.guess': 'quiz.guess',
    'quiz.end': 'quiz.end',
    'quiz.reveal': 'quiz.reveal',
    'apple': 'apple',
    'fruit.drag': 'fruit.drag',
    'fruit.pick': 'fruit.pick',
    'fruit.ten': 'fruit.ten',
    'fruit.many': 'fruit.many',
    'fruit.chain': 'fruit.chain',
    'mine.open': 'mine.open',
    'mine.spread': 'mine.spread',
    'mine.flag': 'mine.flag',
    'mine.unflag': 'mine.unflag',
    'mine.blast': 'mine.blast',
    'mine.clear': 'mine.clear',
    'code.pick': 'code.pick',
    'code.input': 'code.input',
    'code.lock': 'code.lock',
    'code.hit': 'code.hit',
    'code.miss': 'code.miss',
    'code.solve': 'code.solve'
  });

  // 연속 재생 시 자연스럽게 섞이는 변형 그룹 (manifest variant_of + 오목 착수 그룹)
  const VARIANTS = Object.freeze({
    'gomoku': ['gomoku', 'stone.a', 'stone.b', 'stone.c'],
    'chess.move': ['chess.move', 'chess.move_2', 'chess.move_3'],
    'chess.take': ['chess.take', 'chess.take_2', 'chess.take_3'],
    'janggi.move': ['janggi.move', 'janggi.move_2', 'janggi.move_3'],
    'janggi.capture': ['janggi.capture', 'janggi.capture_2', 'janggi.capture_3'],
    'collision': ['collision', 'collision_2', 'collision_3'],
    'alk.light': ['alk.light', 'alk.light_2', 'alk.light_3'],
    'yut.land': ['yut.land', 'yut.land_2', 'yut.land_3'],
    'dice': ['dice', 'dice_2', 'dice_3'],
    'yacht.stop': ['yacht.stop', 'yacht.stop_2', 'yacht.stop_3'],
    'deal': ['deal', 'deal_2', 'deal_3'],
    'cards.slap': ['cards.slap', 'cards.slap_2', 'cards.slap_3'],
    'tile.lay': ['tile.lay', 'tile.lay_2', 'tile.lay_3'],
    'color.play': ['color.play', 'color.play_2', 'color.play_3'],
    'count.select': ['count.select', 'count.select_2', 'count.select_3'],
    'word.send': ['word.send', 'word.send_2', 'word.send_3'],
    'draw.pencil': ['draw.pencil', 'draw.pencil_2', 'draw.pencil_3'],
    'apple': ['apple', 'apple_2', 'apple_3'],
    'fruit.pick': ['fruit.pick', 'fruit.pick_2', 'fruit.pick_3'],
    'mine.open': ['mine.open', 'mine.open_2', 'mine.open_3'],
    'type.key': ['type.a', 'type.b', 'type.c', 'type.d', 'type.e']
  });

  // 게임별 지연 프리로드 그룹
  const GAME_PRELOAD = Object.freeze({
    gomoku: ['gomoku', 'stone.a', 'stone.b', 'stone.c', 'stone.pick', 'stone.illegal', 'stone.five'],
    chess: ['chess.move', 'chess.move_2', 'chess.move_3', 'chess.take', 'chess.take_2', 'chess.take_3', 'chess.check', 'chess.mate', 'chess.castle', 'chess.promote'],
    onechess: ['chess.move', 'chess.move_2', 'chess.move_3', 'chess.take', 'chess.take_2', 'chess.take_3', 'chess.check', 'chess.mate', 'chess.castle', 'chess.promote', 'chess.special', 'color.play', 'color.draw', 'color.reverse', 'color.skip'],
    janggi: ['janggi.move', 'janggi.move_2', 'janggi.move_3', 'janggi.capture', 'janggi.capture_2', 'janggi.capture_3', 'janggi.check', 'janggi.reply', 'janggi.finish'],
    alkkagi: ['janggi.flick', 'janggi.slide', 'collision', 'collision_2', 'collision_3', 'alk.light', 'alk.light_2', 'alk.light_3', 'alk.hard', 'alk.chain', 'alk.fall'],
    quoridor: ['alk.pawn', 'alk.wall', 'alk.invalid', 'alk.goal'],
    yutnori: ['yut.shake', 'yut.throw', 'yut.land', 'yut.land_2', 'yut.land_3', 'yut.stack', 'yut.catch', 'yut.finish', 'yutcall.do', 'yutcall.gae', 'yutcall.geol', 'yutcall.yut', 'yutcall.mo', 'yutcall.back'],
    yacht: ['dice', 'dice_2', 'dice_3', 'yacht.shake', 'yacht.stop', 'yacht.stop_2', 'yacht.stop_3', 'yacht.hold', 'yacht.free', 'yacht.score', 'yacht.jackpot'],
    seotda: ['cards.shuffle', 'cards.deal', 'cards.flip', 'cards.slap', 'cards.slap_2', 'cards.slap_3', 'cards.chips', 'cards.fold', 'cards.show'],
    blackjack: ['deal', 'deal_2', 'deal_3', 'blackjack.shuffle', 'blackjack.hit', 'blackjack.stand', 'blackjack.bust', 'blackjack.blackjack', 'blackjack.chips'],
    tilerummy: ['tile.pick', 'tile.sort', 'tile.lay', 'tile.lay_2', 'tile.lay_3', 'tile.clash', 'tile.valid', 'tile.invalid'],
    colorone: ['color.draw', 'color.play', 'color.play_2', 'color.play_3', 'color.reverse', 'color.skip', 'color.attack', 'color.change', 'color.last', 'deal'],
    baskin31: ['count.select', 'count.select_2', 'count.select_3', 'count.add', 'count.risk', 'count.end', 'count.out'],
    wordchain: ['word.send', 'word.send_2', 'word.send_3', 'word.ok', 'word.unknown', 'word.repeat', 'word.long', 'word.rush'],
    typing: ['type.a', 'type.b', 'type.c', 'type.d', 'type.e', 'type.fix', 'typing.typo', 'typing.line', 'typing.streak', 'typing.goal'],
    catchmind: ['draw.pencil', 'draw.pencil_2', 'draw.pencil_3', 'draw.erase', 'draw.clear', 'draw.paint', 'draw.hint', 'draw.answer'],
    twentyq: ['quiz.ask', 'quiz.yes', 'quiz.no', 'quiz.guess', 'quiz.end', 'quiz.reveal'],
    apple: ['apple', 'apple_2', 'apple_3', 'fruit.drag', 'fruit.pick', 'fruit.pick_2', 'fruit.pick_3', 'fruit.ten', 'fruit.many', 'fruit.chain'],
    minesweeper: ['mine.open', 'mine.open_2', 'mine.open_3', 'mine.spread', 'mine.flag', 'mine.unflag', 'mine.blast', 'mine.clear'],
    codebreaker: ['code.pick', 'code.input', 'code.lock', 'code.hit', 'code.miss', 'code.solve']
  });

  const COMMON_IDS = ['tap', 'done', 'notice', 'deny'];

  let _ctx = null;
  let _sfxGain = null;
  let _sfxMuted = localStorage.getItem('arcade_sfx_muted') === 'true';
  let _bgmMuted = localStorage.getItem('arcade_bgm_muted') === 'true';
  let _sfxVolume = parseFloat(localStorage.getItem('arcade_sfx_vol') || '0.7');
  let _bgmVolume = parseFloat(localStorage.getItem('arcade_bgm_vol') || '0.35');
  if (!Number.isFinite(_sfxVolume)) _sfxVolume = 0.7;
  if (!Number.isFinite(_bgmVolume)) _bgmVolume = 0.35;

  // 버퍼 캐시 & 중복 재생 방지
  const _buffers = Object.create(null);
  const _rawBuffers = Object.create(null);
  const _rawLoading = Object.create(null);
  const _loading = Object.create(null);
  const _lastVariantIdx = Object.create(null);
  const _bufTrim = (typeof WeakMap === 'function') ? new WeakMap() : null;
  let _corePreloaded = false;
  let _allPreloadScheduled = false;
  let _lastDedicatedMs = 0;
  let _lastEmojiSfxAt = 0;

  function _nowMs() {
    return (typeof performance !== 'undefined' && typeof performance.now === 'function')
      ? performance.now()
      : Date.now();
  }

  function _getCtx() {
    if (!_ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        try {
          _ctx = new AudioCtx({ latencyHint: 'interactive' });
        } catch (_) {
          _ctx = new AudioCtx();
        }
      }
    }
    if (_ctx && _ctx.state === 'suspended') {
      _ctx.resume().catch(() => {});
    }
    return _ctx;
  }

  function _getSfxGain(ctx) {
    if (!ctx) return null;
    if (!_sfxGain) {
      _sfxGain = ctx.createGain();
      _sfxGain.gain.setValueAtTime(_sfxMuted ? 0 : _sfxVolume, ctx.currentTime);
      _sfxGain.connect(ctx.destination);
    }
    return _sfxGain;
  }

  function _computeTrimOffset(buf) {
    if (!buf || !buf.sampleRate || !buf.length) return 0;
    const maxSamples = Math.min(buf.length, Math.floor(buf.sampleRate * 0.06));
    const channels = Math.min(buf.numberOfChannels || 1, 2);
    const threshold = 0.002;
    let first = -1;
    for (let ch = 0; ch < channels; ch++) {
      let data;
      try { data = buf.getChannelData(ch); } catch (_) { continue; }
      const limit = first >= 0 ? Math.min(maxSamples, first) : maxSamples;
      for (let i = 0; i < limit; i++) {
        if (Math.abs(data[i]) > threshold) {
          first = i;
          break;
        }
      }
    }
    if (first <= 0) return 0;
    const offset = Math.max(0, (first / buf.sampleRate) - 0.0002);
    return Math.min(offset, Math.max(0, buf.duration - 0.02));
  }

  function _decodeRaw(ctx, ab) {
    const copy = (ab && typeof ab.slice === 'function') ? ab.slice(0) : ab;
    return new Promise((resolve, reject) => {
      try {
        const p = ctx.decodeAudioData(copy, resolve, reject);
        if (p && typeof p.then === 'function') p.then(resolve, reject);
      } catch (err) {
        reject(err);
      }
    });
  }

  function _fetchRaw(id, url) {
    if (_rawBuffers[id]) return Promise.resolve(_rawBuffers[id]);
    if (_rawLoading[id]) return _rawLoading[id];
    if (typeof fetch !== 'function') return Promise.resolve(null);
    _rawLoading[id] = fetch(url, { cache: 'force-cache' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((ab) => {
        _rawBuffers[id] = ab;
        return ab;
      })
      .catch(() => null)
      .then((ab) => {
        if (!ab) delete _rawLoading[id];
        return ab;
      });
    return _rawLoading[id];
  }

  function _decode(ctx, url) {
    return fetch(url, { cache: 'force-cache' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((ab) => _decodeRaw(ctx, ab));
  }

  function _loadId(id) {
    if (!id) return Promise.resolve(null);
    if (_buffers[id]) return Promise.resolve(_buffers[id]);
    if (_loading[id]) return _loading[id];
    const ctx = _getCtx();
    if (!ctx || typeof fetch !== 'function') return Promise.resolve(null);

    const url = `${SFX_BASE}${encodeURIComponent(id)}.mp3?v=${SFX_VER}`;
    const rawPromise = _rawBuffers[id]
      ? Promise.resolve(_rawBuffers[id])
      : _fetchRaw(id, url);
    _loading[id] = rawPromise
      .then((ab) => (ab ? _decodeRaw(ctx, ab) : null))
      .then((buf) => {
        if (buf) {
          _buffers[id] = buf;
          if (_bufTrim) _bufTrim.set(buf, _computeTrimOffset(buf));
          delete _rawBuffers[id];
        }
        return buf;
      })
      .catch(() => null)
      .then((buf) => {
        if (!buf) delete _loading[id];
        return buf;
      });
    return _loading[id];
  }

  function _collectAllSfxIds() {
    const seen = Object.create(null);
    const out = [];
    const add = (id) => {
      if (!id || seen[id]) return;
      seen[id] = true;
      out.push(id);
    };
    COMMON_IDS.forEach(add);
    Object.keys(VARIANTS).forEach((k) => {
      const pool = VARIANTS[k];
      if (Array.isArray(pool)) pool.forEach(add);
    });
    Object.keys(GAME_PRELOAD).forEach((k) => {
      const list = GAME_PRELOAD[k];
      if (Array.isArray(list)) list.forEach(add);
    });
    Object.keys(EVENTS).forEach((k) => {
      const mapped = EVENTS[k];
      if (typeof mapped === 'string') {
        if (VARIANTS[mapped]) VARIANTS[mapped].forEach(add);
        else add(mapped);
      }
    });
    return out;
  }

  function _preloadAllBackground() {
    if (_allPreloadScheduled) return;
    _allPreloadScheduled = true;
    const queue = _collectAllSfxIds().filter((id) => !_buffers[id] && !_loading[id]);
    if (!queue.length) return;
    let idx = 0;
    const concurrency = 4;
    const pump = () => {
      if (idx >= queue.length) return;
      const id = queue[idx++];
      _loadId(id).then(() => { pump(); });
    };
    const start = () => {
      for (let i = 0; i < concurrency; i++) pump();
    };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(start, { timeout: 1000 });
    } else {
      setTimeout(start, 120);
    }
  }

  function _prefetchCommonRaw() {
    if (typeof fetch !== 'function') return;
    COMMON_IDS.forEach((id) => {
      const url = `${SFX_BASE}${encodeURIComponent(id)}.mp3?v=${SFX_VER}`;
      _fetchRaw(id, url);
    });
  }

  function preloadCore() {
    if (_corePreloaded) return;
    _corePreloaded = true;
    const corePromises = COMMON_IDS.map((id) => _loadId(id));
    _loadLobbyBgm();
    Promise.all(corePromises).then(_preloadAllBackground, _preloadAllBackground);
  }

  function preloadGame(gameKey) {
    const key = String(gameKey || '').trim().toLowerCase();
    const list = GAME_PRELOAD[key];
    if (!Array.isArray(list)) return;
    list.forEach((id) => { _loadId(id); });
  }

  function _pickVariant(baseId) {
    const pool = VARIANTS[baseId];
    if (!pool || pool.length <= 1) return baseId;
    let idx = Math.floor(Math.random() * pool.length);
    if (pool.length > 1 && idx === _lastVariantIdx[baseId]) {
      idx = (idx + 1) % pool.length;
    }
    _lastVariantIdx[baseId] = idx;
    return pool[idx];
  }

  function _playBuffer(buf, opts) {
    const ctx = _getCtx();
    const out = _getSfxGain(ctx);
    if (!ctx || !out || !buf) return;
    try {
      const o = opts || {};
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const rate = o.rate ? Math.max(0.5, Math.min(2.2, o.rate)) : 1;
      if (o.rate) src.playbackRate.setValueAtTime(rate, ctx.currentTime);

      const hasDelay = Boolean(o.delay && o.delay > 0);
      const startAt = hasDelay ? (ctx.currentTime + o.delay) : 0;
      const gainTime = hasDelay ? startAt : ctx.currentTime;
      if (o.gain !== undefined && o.gain !== 1) {
        const g = ctx.createGain();
        g.gain.setValueAtTime(Math.max(0, Math.min(1.2, o.gain)), gainTime);
        src.connect(g);
        g.connect(out);
      } else {
        src.connect(out);
      }

      const trim = _bufTrim ? (_bufTrim.get(buf) || 0) : 0;
      const rawOffset = o.offset !== undefined ? o.offset : trim;
      const offset = Math.min(Math.max(0, rawOffset), Math.max(0, buf.duration - 0.02));
      if (o.duration) {
        const remaining = Math.max(0.02, buf.duration - offset);
        const dur = Math.max(0.02, Math.min(o.duration, remaining));
        src.start(startAt, offset, dur);
      } else {
        src.start(startAt, offset);
      }
    } catch (_) {}
  }

  function _markDedicated(id) {
    if (id && id !== 'tap') {
      _lastDedicatedMs = _nowMs();
    }
  }

  function hadDedicatedSince(ts) {
    return _lastDedicatedMs >= ts;
  }

  /**
   * ID 직접 재생 (변형 자동 순환, 원본 음량 보존)
   */
  function play(id, opts) {
    if (!id) return false;
    _markDedicated(id);
    if (_sfxMuted || _sfxVolume <= 0) return true;
    const ctx = _getCtx();
    if (!ctx) return false;

    const chosen = (opts && opts.exact) ? id : _pickVariant(id);
    const buf = _buffers[chosen] || _buffers[id];
    if (buf) {
      _playBuffer(buf, opts);
      return true;
    }

    _loadId(chosen).then((loaded) => {
      if (loaded && !_sfxMuted && _sfxVolume > 0) {
        // 짧은 UI/즉발 사운드만 지연 재생 허용 (과거 클릭 지연 누적 방지)
        if (!opts || !opts.noLate) _playBuffer(loaded, opts);
      }
    });
    return false;
  }

  /**
   * events.json 키로 재생 (null이면 반드시 무음!)
   */
  function playEvent(eventKey, opts) {
    if (!Object.prototype.hasOwnProperty.call(EVENTS, eventKey)) return false;
    const mapped = EVENTS[eventKey];
    if (mapped === null) return true; // 의도적 무음: 이전 파일/기본 클릭으로 대체 금지
    return play(mapped, opts);
  }

  function _unlock() {
    const ctx = _getCtx();
    preloadCore();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().then(() => {
        if (!_bgmMuted && !_bgmPlaying) startBgm(_currentTrack);
      }).catch(() => {});
    } else if (!_bgmMuted && !_bgmPlaying) {
      startBgm(_currentTrack);
    }
  }
  function _keepAwake() {
    if (_ctx && _ctx.state === 'suspended') {
      _ctx.resume().catch(() => {});
    }
  }
  _prefetchCommonRaw();
  window.addEventListener('click', _unlock, { once: true, passive: true });
  window.addEventListener('keydown', _unlock, { once: true, passive: true });
  window.addEventListener('touchstart', _unlock, { once: true, passive: true });
  window.addEventListener('pointerdown', _unlock, { once: true, passive: true });
  window.addEventListener('pointerdown', _keepAwake, { passive: true });
  window.addEventListener('keydown', _keepAwake, { passive: true });
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') _keepAwake();
    });
  }

  /* ═══════════════════════════════════════════════════════════════════
     BGM 엔진
     - 'lobby': assets/bgm/lobby.mp3 (32.00s 무음 갭 없는 Web Audio 루프)
     - 'wordchain': 기존 가속형 시티팝 루프 (시간 압박 템포 동기화 유지)
     ═══════════════════════════════════════════════════════════════════ */
  let _bgmPlaying = false;
  let _currentTrack = 'lobby';
  let _bgmMasterGain = null;
  let _lobbyBgmBuffer = null;
  let _lobbyBgmLoading = null;
  let _lobbyBgmSource = null;

  // wordchain 가속 트랙 전용 상태
  let _bgmTimer = null;
  let _bgmStep = 0;
  let _currentInterval = 132;
  let _bgmFilter = null;
  let _nextNoteTime = 0;
  let _noiseBuffer = null;

  const WORDCHAIN_LEAD_MIDI = [
    69, 0, 72, 76, 0, 0, 79, 0, 76, 0, 72, 0, 71, 0, 72, 0,
    65, 0, 69, 72, 0, 0, 76, 0, 72, 0, 69, 0, 67, 0, 69, 0,
    62, 0, 65, 69, 0, 0, 74, 0, 72, 0, 69, 0, 65, 0, 69, 0,
    64, 0, 67, 71, 0, 0, 74, 0, 76, 0, 74, 0, 71, 0, 67, 0
  ];
  const WORDCHAIN_BASS_MIDI = [
    45, 0, 45, 0, 52, 0, 45, 0, 45, 0, 45, 0, 52, 0, 48, 0,
    41, 0, 41, 0, 48, 0, 41, 0, 41, 0, 41, 0, 48, 0, 45, 0,
    38, 0, 38, 0, 45, 0, 38, 0, 38, 0, 38, 0, 45, 0, 41, 0,
    40, 0, 40, 0, 47, 0, 40, 0, 40, 0, 47, 0, 43, 0, 40, 0
  ];
  const WORDCHAIN_CHORD_VOICINGS = [
    [60, 64, 67, 71],
    [57, 60, 64, 69],
    [57, 60, 64, 69],
    [59, 62, 66, 67]
  ];

  function _midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function _getNoiseBuffer(ctx) {
    if (_noiseBuffer) return _noiseBuffer;
    const bufferSize = Math.floor(ctx.sampleRate * 0.08);
    _noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = _noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) output[i] = Math.random() * 2 - 1;
    return _noiseBuffer;
  }

  function _ensureBgmBus(ctx) {
    if (!_bgmMasterGain) {
      _bgmMasterGain = ctx.createGain();
      _bgmMasterGain.gain.setValueAtTime(_bgmMuted ? 0 : _bgmVolume * 0.55, ctx.currentTime);
      _bgmMasterGain.connect(ctx.destination);
    }
    if (!_bgmFilter) {
      _bgmFilter = ctx.createBiquadFilter();
      _bgmFilter.type = 'lowpass';
      _bgmFilter.frequency.setValueAtTime(2400, ctx.currentTime);
      _bgmFilter.Q.setValueAtTime(0.45, ctx.currentTime);
      _bgmFilter.connect(_bgmMasterGain);
    }
  }

  function _loadLobbyBgm() {
    if (_lobbyBgmBuffer) return Promise.resolve(_lobbyBgmBuffer);
    if (_lobbyBgmLoading) return _lobbyBgmLoading;
    const ctx = _getCtx();
    if (!ctx || typeof fetch !== 'function') return Promise.resolve(null);

    _lobbyBgmLoading = _decode(ctx, BGM_LOBBY_URL)
      .then((buf) => {
        _lobbyBgmBuffer = buf;
        return buf;
      })
      .catch(() => null)
      .then((buf) => {
        if (!buf) _lobbyBgmLoading = null;
        return buf;
      });
    return _lobbyBgmLoading;
  }

  function _stopLobbySource() {
    if (_lobbyBgmSource) {
      try { _lobbyBgmSource.stop(); } catch (_) {}
      try { _lobbyBgmSource.disconnect(); } catch (_) {}
      _lobbyBgmSource = null;
    }
  }

  function _startLobbyTrack(ctx) {
    _stopLobbySource();
    _ensureBgmBus(ctx);
    const begin = (buf) => {
      if (!_bgmPlaying || _bgmMuted || _currentTrack !== 'lobby' || !buf) return;
      _stopLobbySource();
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = 0;
      src.loopEnd = Math.min(buf.duration, BGM_LOBBY_LOOP_END);
      src.connect(_bgmMasterGain);
      _bgmMasterGain.gain.setTargetAtTime(_bgmMuted ? 0 : _bgmVolume * 0.55, ctx.currentTime, 0.08);
      try { src.start(0); } catch (_) {}
      _lobbyBgmSource = src;
    };

    if (_lobbyBgmBuffer) {
      begin(_lobbyBgmBuffer);
    } else {
      _loadLobbyBgm().then(begin);
    }
  }

  function startBgm(track = 'lobby') {
    _currentTrack = track;
    if (_bgmMuted) return;
    const ctx = _getCtx();
    if (!ctx) return;
    if (_bgmPlaying && track === 'lobby' && _lobbyBgmSource) return;

    stopBgm();
    _currentTrack = track;
    _bgmPlaying = true;
    _ensureBgmBus(ctx);

    if (track === 'wordchain') {
      _bgmStep = 0;
      _currentInterval = 132;
      _bgmFilter.frequency.setValueAtTime(2400, ctx.currentTime);
      _bgmMasterGain.gain.setTargetAtTime(_bgmVolume * 0.28, ctx.currentTime, 0.06);
      _nextNoteTime = ctx.currentTime + 0.04;
      _scheduleBgmAhead();
      _bgmTimer = setInterval(_scheduleBgmAhead, 25);
    } else {
      _startLobbyTrack(ctx);
    }
  }

  function stopBgm() {
    _bgmPlaying = false;
    _stopLobbySource();
    if (_bgmTimer) {
      clearInterval(_bgmTimer);
      _bgmTimer = null;
    }
  }

  function setBgmSpeed(ratio = 1.0) {
    if (!_bgmPlaying || _currentTrack !== 'wordchain') return;
    const clamped = Math.max(0, Math.min(1, ratio));
    const targetInterval = Math.round(86 + clamped * (132 - 86));
    if (Math.abs(_currentInterval - targetInterval) >= 3) {
      _currentInterval = targetInterval;
    }
  }

  function _scheduleBgmAhead() {
    if (!_bgmPlaying || _bgmMuted || _currentTrack !== 'wordchain') return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const ctx = _getCtx();
    if (!ctx) return;
    if (_nextNoteTime < ctx.currentTime - 0.2) _nextNoteTime = ctx.currentTime + 0.03;
    while (_nextNoteTime < ctx.currentTime + 0.12) {
      const stepDur = _currentInterval / 1000;
      _scheduleWordchainStep(_bgmStep, _nextNoteTime, stepDur);
      _nextNoteTime += stepDur;
      _bgmStep++;
    }
  }

  function _scheduleWordchainStep(step, t, stepDur) {
    const ctx = _ctx;
    if (!ctx || !_bgmFilter) return;
    try {
      const idx = step % WORDCHAIN_LEAD_MIDI.length;
      const barStep = step % 16;
      const barIdx = Math.floor(idx / 16) % WORDCHAIN_CHORD_VOICINGS.length;

      const leadMidi = WORDCHAIN_LEAD_MIDI[idx];
      if (leadMidi > 0) {
        const freq = _midiToFreq(leadMidi);
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.14, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.2, stepDur * 1.6));
        osc.connect(g);
        g.connect(_bgmFilter);
        osc.start(t);
        osc.stop(t + Math.max(0.22, stepDur * 1.65));
      }
      if (barStep === 0 || barStep === 8) {
        WORDCHAIN_CHORD_VOICINGS[barIdx].forEach((m, vIdx) => {
          const cOsc = ctx.createOscillator();
          const cGain = ctx.createGain();
          cOsc.type = 'sine';
          cOsc.frequency.setValueAtTime(_midiToFreq(m), t);
          const onset = t + vIdx * 0.014;
          cGain.gain.setValueAtTime(0.0001, onset);
          cGain.gain.linearRampToValueAtTime(0.045, onset + 0.05);
          cGain.gain.exponentialRampToValueAtTime(0.0001, onset + stepDur * 7.5);
          cOsc.connect(cGain);
          cGain.connect(_bgmFilter);
          cOsc.start(onset);
          cOsc.stop(onset + stepDur * 7.8);
        });
      }
      const bassMidi = WORDCHAIN_BASS_MIDI[step % WORDCHAIN_BASS_MIDI.length];
      if (bassMidi > 0) {
        const bOsc = ctx.createOscillator();
        const bGain = ctx.createGain();
        bOsc.type = 'sine';
        bOsc.frequency.setValueAtTime(_midiToFreq(bassMidi), t);
        bGain.gain.setValueAtTime(0.0001, t);
        bGain.gain.linearRampToValueAtTime(0.22, t + 0.016);
        bGain.gain.exponentialRampToValueAtTime(0.0001, t + stepDur * 1.4);
        bOsc.connect(bGain);
        bGain.connect(_bgmFilter);
        bOsc.start(t);
        bOsc.stop(t + stepDur * 1.45);
      }
      if (barStep % 4 === 0) {
        const kOsc = ctx.createOscillator();
        const kGain = ctx.createGain();
        kOsc.type = 'sine';
        kOsc.frequency.setValueAtTime(98, t);
        kOsc.frequency.exponentialRampToValueAtTime(46, t + 0.08);
        kGain.gain.setValueAtTime(0.0001, t);
        kGain.gain.linearRampToValueAtTime(0.15, t + 0.007);
        kGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
        kOsc.connect(kGain);
        kGain.connect(_bgmMasterGain);
        kOsc.start(t);
        kOsc.stop(t + 0.11);
      }
      if (barStep % 2 === 0) {
        const noise = _getNoiseBuffer(ctx);
        if (noise) {
          const hSrc = ctx.createBufferSource();
          hSrc.buffer = noise;
          const hp = ctx.createBiquadFilter();
          hp.type = 'highpass';
          hp.frequency.setValueAtTime(5200, t);
          const hGain = ctx.createGain();
          hGain.gain.setValueAtTime(0.0001, t);
          hGain.gain.linearRampToValueAtTime(0.02, t + 0.004);
          hGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
          hSrc.connect(hp);
          hp.connect(hGain);
          hGain.connect(_bgmMasterGain);
          hSrc.start(t);
          hSrc.stop(t + 0.036);
        }
      }
    } catch (_) {}
  }

  function setBgmVolume(val) {
    _bgmVolume = Math.max(0, Math.min(1, parseFloat(val)));
    localStorage.setItem('arcade_bgm_vol', _bgmVolume);
    if (_bgmMasterGain && _ctx) {
      const scale = _currentTrack === 'wordchain' ? 0.28 : 0.55;
      _bgmMasterGain.gain.setTargetAtTime(_bgmMuted ? 0 : _bgmVolume * scale, _ctx.currentTime, 0.04);
    }
    if (_bgmVolume > 0 && !_bgmMuted && !_bgmPlaying) startBgm(_currentTrack);
  }

  function setSfxVolume(val) {
    _sfxVolume = Math.max(0, Math.min(1, parseFloat(val)));
    localStorage.setItem('arcade_sfx_vol', _sfxVolume);
    if (_sfxGain && _ctx) {
      _sfxGain.gain.setTargetAtTime(_sfxMuted ? 0 : _sfxVolume, _ctx.currentTime, 0.02);
    }
  }

  function toggleBgmMute() {
    _bgmMuted = !_bgmMuted;
    localStorage.setItem('arcade_bgm_muted', _bgmMuted);
    if (_bgmMuted) stopBgm();
    else startBgm(_currentTrack);
    return _bgmMuted;
  }

  function toggleSfxMute() {
    _sfxMuted = !_sfxMuted;
    localStorage.setItem('arcade_sfx_muted', _sfxMuted);
    if (_sfxGain && _ctx) {
      _sfxGain.gain.setTargetAtTime(_sfxMuted ? 0 : _sfxVolume, _ctx.currentTime, 0.02);
    }
    return _sfxMuted;
  }

  /* ═══════════════════════════════════════════════════════════════════
     기존 호환 API (V2 events.json 규격대로 매핑 — null은 반드시 무음)
     ═══════════════════════════════════════════════════════════════════ */
  const playClick = () => playEvent('ui.click');
  const playReady = () => playEvent('social.ready');
  const playStart = () => {
    _markDedicated('countdown');
    if (!_sfxMuted && _sfxVolume > 0) {
      const ctx = _getCtx();
      const out = _getSfxGain(ctx);
      if (ctx && out) {
        try {
          _playTone(ctx, out, 'triangle', 783.99, 783.99, 0.00, 0.085, 0.22, 3200);
          _playTone(ctx, out, 'triangle', 1046.50, 1046.50, 0.07, 0.17, 0.26, 3600);
          _playTone(ctx, out, 'sine', 1318.51, 1340.00, 0.10, 0.22, 0.14, 4000);
          return true;
        } catch (err) {
          console.warn('[Sound] playStart synth warn:', err);
        }
      }
    }
    return playEvent('result.start');
  };
  const playCountdown = (num) => {
    _markDedicated('countdown');
    if (num === 0) return playStart();
    if (_sfxMuted || _sfxVolume <= 0) return true;
    const freqMap = { 3: 523.25, 2: 587.33, 1: 659.25 };
    const freq = freqMap[num];
    if (!freq) return false;
    const ctx = _getCtx();
    const out = _getSfxGain(ctx);
    if (!ctx || !out) return playEvent('ui.click');
    try {
      _playTone(ctx, out, 'triangle', freq, freq * 0.992, 0.00, 0.13, 0.24, 2800);
      _playTone(ctx, out, 'sine', freq * 2, freq * 1.98, 0.00, 0.07, 0.08, 3400);
      return true;
    } catch (err) {
      console.warn('[Sound] playCountdown synth warn:', err);
      return playEvent('ui.click');
    }
  };
  const playChat = () => playEvent('chat.receive'); // null -> 무음
  const playTestSample = () => playEvent('turn');   // notice

  const playStone = () => play('gomoku');
  const playApplePop = () => play('apple');
  const playTypeKey = () => play('type.key');
  const playWordSubmit = () => play('word.ok');
  const playBaskinPick = () => play('count.select');
  const playWin = () => playEvent('win');
  const playWinSound = () => playEvent('win');
  const playLose = () => playEvent('lose');
  const playError = () => playEvent('wrong');
  const playDing = () => playEvent('correct');
  const playTick = () => playEvent('clock.tick');   // null -> 무음
  const playPop = () => true;                       // V2: 불필요한 공통 팝 무음
  const playWater = () => true;                     // 전용 draw.* 사용
  const playTrash = () => play('draw.clear');
  const playBomb = () => {
    _markDedicated('mine.blast');
    if (_sfxMuted || _sfxVolume <= 0) return true;
    if (play('mine.blast', { noLate: true })) return true;
    const ctx = _getCtx();
    const out = _getSfxGain(ctx);
    if (!ctx || !out) return false;
    try {
      const now = ctx.currentTime;
      const dur = 0.42;
      // 1) Sub-bass punch drop
      _playTone(ctx, out, 'sawtooth', 150, 36, 0.00, 0.34, 0.34, 480);
      _playTone(ctx, out, 'sine', 92, 28, 0.00, 0.40, 0.38, 240);
      // 2) Filtered explosion noise burst
      const sampleRate = ctx.sampleRate || 44100;
      const len = Math.floor(sampleRate * dur);
      const noiseBuf = ctx.createBuffer(1, len, sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, 1.8);
        data[i] = (Math.random() * 2 - 1) * env;
      }
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1400, now);
      lp.frequency.exponentialRampToValueAtTime(160, now + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.42, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(lp);
      lp.connect(g);
      g.connect(out);
      src.start(now);
      src.stop(now + dur + 0.02);
      return true;
    } catch (err) {
      console.warn('[Sound] playBomb synth warn:', err);
      return playEvent('wrong');
    }
  };
  const playTurnNotify = () => playEvent('turn');
  const playTimerUrgent = (sec = 10) => {
    if (sec >= 6) return playEvent('clock.warn');
    return playEvent('clock.tick');                 // null -> 무음
  };
  function _playTone(ctx, out, type, fStart, fEnd, delay, dur, peak, cutoff) {
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, fStart), t0);
    if (fEnd && fEnd !== fStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, fEnd), t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + Math.min(0.008, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    if (cutoff) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(cutoff, t0);
      lp.Q.setValueAtTime(0.7, t0);
      osc.connect(lp);
      lp.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(out);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  const playEmoji = (kind = '') => {
    _markDedicated('emoji');
    if (_sfxMuted || _sfxVolume <= 0) return true;
    const nowMs = _nowMs();
    if (nowMs - _lastEmojiSfxAt < 120) return true;
    _lastEmojiSfxAt = nowMs;
    const ctx = _getCtx();
    const out = _getSfxGain(ctx);
    if (!ctx || !out) return false;
    try {
      const k = String(kind || '');
      if (k === 'laugh' || k === '😂') {
        _playTone(ctx, out, 'sine', 660, 760, 0.00, 0.055, 0.16, 2600);
        _playTone(ctx, out, 'sine', 820, 920, 0.06, 0.055, 0.15, 2600);
        _playTone(ctx, out, 'sine', 740, 880, 0.12, 0.065, 0.14, 2600);
        _playTone(ctx, out, 'sine', 960, 1080, 0.185, 0.07, 0.11, 2800);
      } else if (k === 'angry' || k === '😡') {
        _playTone(ctx, out, 'triangle', 220, 150, 0.00, 0.095, 0.24, 680);
        _playTone(ctx, out, 'triangle', 190, 128, 0.105, 0.115, 0.22, 620);
      } else if (k === 'surprise' || k === '😮') {
        _playTone(ctx, out, 'sine', 370, 880, 0.00, 0.15, 0.20, 2800);
        _playTone(ctx, out, 'sine', 980, 1180, 0.11, 0.09, 0.09, 3000);
      } else if (k === 'celebrate' || k === '🎉') {
        _playTone(ctx, out, 'triangle', 587, 587, 0.00, 0.08, 0.16, 2800);
        _playTone(ctx, out, 'triangle', 784, 784, 0.065, 0.085, 0.16, 3000);
        _playTone(ctx, out, 'triangle', 1046, 1046, 0.13, 0.13, 0.17, 3200);
        _playTone(ctx, out, 'sine', 1318, 1340, 0.17, 0.18, 0.11, 3600);
      } else {
        _playTone(ctx, out, 'sine', 520, 740, 0.00, 0.09, 0.14, 2400);
      }
      return true;
    } catch (_) {
      return false;
    }
  };

  // 윷놀이
  const playYutThrow = () => play('yut.throw');
  const playYutResult = (key) => {
    const map = {
      do: 'yutcall.do',
      gae: 'yutcall.gae',
      geol: 'yutcall.geol',
      yut: 'yutcall.yut',
      mo: 'yutcall.mo',
      backdo: 'yutcall.back',
      nak: 'wrong'
    };
    const ev = map[key];
    return ev ? (EVENTS[ev] ? playEvent(ev) : play(ev)) : false;
  };
  const playPieceSelect = () => playEvent('ui.click');
  const playPieceMove = () => play('alk.pawn');
  const playPieceCatch = () => play('yut.catch');
  const playPieceStack = () => play('yut.stack');
  const playPieceGoal = () => play('yut.finish');

  // 요트 다이스
  const playDiceAlign = () => play('yacht.stop');
  let _lastDiceRattleAt = 0;
  const playDiceRattle = (intensity = 0.65) => {
    const nowMs = Date.now();
    if (nowMs - _lastDiceRattleAt < 260) return true;
    _lastDiceRattleAt = nowMs;
    return play('yacht.shake', { gain: Math.max(0.4, Math.min(1, intensity)) });
  };
  const playDicePour = () => play('dice');
  let _lastDiceHitAt = 0;
  const playDiceHit = (velocity = 0.6, surface = 'felt') => {
    const nowMs = Date.now();
    if (nowMs - _lastDiceHitAt < 90) return true;
    _lastDiceHitAt = nowMs;
    if (surface === 'dice') return play('yacht.stop', { gain: Math.max(0.35, Math.min(1, velocity)) });
    return play('yut.land', { gain: Math.max(0.3, Math.min(0.9, velocity)) });
  };
  const playComboAnnouncement = (isYacht = false) => play(isYacht ? 'yacht.jackpot' : 'yacht.score');

  // 알까기
  const playAlkkagiFlick = (powerRatio = 0.5) => play('janggi.flick', { gain: Math.max(0.45, Math.min(1, 0.35 + powerRatio * 0.65)) });
  let _lastAlkHitMs = 0;
  const playAlkkagiHit = (impactSpeed = 1.0) => {
    const nowMs = Date.now();
    if (nowMs - _lastAlkHitMs < 45) return true;
    _lastAlkHitMs = nowMs;
    const spd = Math.max(0.1, Math.min(2.0, impactSpeed));
    if (spd < 0.45) return play('alk.light', { gain: Math.max(0.35, spd * 1.4) });
    if (spd > 1.15) return play('alk.hard', { gain: Math.min(1, spd * 0.72) });
    return play('collision', { gain: Math.min(1, 0.4 + spd * 0.55) });
  };
  const playAlkkagiFall = () => play('alk.fall');
  const playAlkkagiSelect = () => play('stone.pick');

  // 화투 / 섯다 / 블랙잭
  const playHwatuDeal = () => play('cards.deal');
  const playHwatuSnap = () => play('cards.slap');
  const playChipBet = () => play('cards.chips');
  const playSeotdaFold = () => play('cards.fold');
  const playSeotdaDdaeng = () => play('cards.show');
  const playSeotdaGwang = () => play('cards.show');
  const playSeotdaRematch = () => playEvent('result.round'); // null -> 무음

  // 타일 러미
  const playTilePickup = () => play('tile.pick');
  const playTileGroupPickup = () => play('tile.pick');
  let _lastTileSlideTs = 0;
  const playTileSlide = () => {
    const ts = Date.now();
    if (ts - _lastTileSlideTs < 90) return true;
    _lastTileSlideTs = ts;
    return play('tile.clash', { gain: 0.45 });
  };
  const playTileDrop = () => play('tile.lay');
  const playTileSort = () => play('tile.sort');
  const playTileDraw = () => play('tile.pick');
  const playTileReset = () => play('tile.clash');
  const playTileInvalid = () => play('tile.invalid');
  const playTileCommit = () => play('tile.valid');

  // 컬러원 / 원 체스
  const playCardPlay = (value = '', isRemote = false) => {
    const g = isRemote ? 0.65 : 1.0;
    if (value === 'wild4' || value === 'draw2') return play('color.attack', { gain: g });
    if (value === 'wild') return play('color.play', { gain: g * 0.85 });
    if (value === 'reverse') return play('color.reverse', { gain: g });
    if (value === 'skip') return play('color.skip', { gain: g });
    return play('color.play', { gain: g });
  };
  const playCardDeal = () => play('deal');
  const playCardDraw = () => play('color.draw');
  const playCardPenalty = () => play('color.attack');
  const playCardSort = () => playEvent('ui.tab'); // null -> 무음
  const playCardSelect = () => play('color.play', { gain: 0.55 });
  const playCardPass = () => playEvent('ui.cancel'); // null -> 무음
  const playColorPick = () => play('tile.pick', { gain: 0.65 });
  const playUnoDanger = () => play('color.last');
  const playUnoCatch = () => play('color.attack');
  const playUnoShout = () => play('color.last');
  const playStackBuild = () => play('color.attack');

  return {
    EVENTS,
    preloadCore,
    preloadGame,
    play,
    playEvent,
    hadDedicatedSince,
    startBgm,
    stopBgm,
    setBgmSpeed,
    setBgmVolume,
    setSfxVolume,
    toggleBgmMute,
    toggleSfxMute,
    isBgmMuted: () => _bgmMuted,
    isSfxMuted: () => _sfxMuted,
    getBgmVolume: () => _bgmVolume,
    getSfxVolume: () => _sfxVolume,
    playTestSample,
    playClick,
    playReady,
    playStart,
    playCountdown,
    playChat,
    playStone,
    playPop,
    playWater,
    playTrash,
    playBomb,
    playWinSound,
    playApplePop,
    playTypeKey,
    playWordSubmit,
    playBaskinPick,
    playWin,
    playLose,
    playError,
    playYutThrow,
    playYutResult,
    playPieceSelect,
    playPieceMove,
    playPieceCatch,
    playPieceStack,
    playPieceGoal,
    playDing,
    playTick,
    playDiceAlign,
    playDiceRattle,
    playDicePour,
    playDiceHit,
    playComboAnnouncement,
    playAlkkagiFlick,
    playAlkkagiHit,
    playAlkkagiFall,
    playAlkkagiSelect,
    playHwatuDeal,
    playHwatuSnap,
    playChipBet,
    playSeotdaFold,
    playSeotdaDdaeng,
    playSeotdaGwang,
    playSeotdaRematch,
    playEmoji,
    playTilePickup,
    playTileGroupPickup,
    playTileSlide,
    playTileDrop,
    playTileSort,
    playTileDraw,
    playTileReset,
    playTileInvalid,
    playTileCommit,
    playTurnNotify,
    playTimerUrgent,
    playCardPlay,
    playCardDeal,
    playCardDraw,
    playCardPenalty,
    playCardSort,
    playCardSelect,
    playCardPass,
    playColorPick,
    playUnoDanger,
    playUnoCatch,
    playUnoShout,
    playStackBuild
  };
})();

if (typeof window !== 'undefined') {
  window.Sound = Sound;
}
