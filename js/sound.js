/**
 * sound.js - GachiArcade v5.5 Hybrid Sample + Warm Acoustic Web Audio Engine
 * - GachiArcade-SFX 10종 샘플(.ogg + Safari/iOS용 .mp3 폴백) 기반 즉각 재생
 * - 모든 보조 효과음도 거친 sawtooth/square 파형을 제거하고 동일한 목재/마림바/세라믹 톤으로 통일
 * - 공유 DynamicsCompressor 리미터로 다중 충돌 시 클리핑 방지
 */
const Sound = (() => {
  'use strict';

  const SFX_ASSET_VER = '5.5.0';
  const SFX_BASE = 'assets/sfx/';
  const SAMPLE_IDS = [
    'gomoku',
    'collision',
    'apple',
    'dice',
    'deal',
    'correct',
    'wrong',
    'turn',
    'win',
    'lose'
  ];

  let _ctx = null;
  let _sfxBus = null;
  let _sfxLimiter = null;
  let _sfxMuted = localStorage.getItem('arcade_sfx_muted') === 'true';
  let _bgmMuted = localStorage.getItem('arcade_bgm_muted') === 'true';

  let _sfxVolume = parseFloat(localStorage.getItem('arcade_sfx_vol') || '0.7');
  let _bgmVolume = parseFloat(localStorage.getItem('arcade_bgm_vol') || '0.35');
  if (!Number.isFinite(_sfxVolume)) _sfxVolume = 0.7;
  if (!Number.isFinite(_bgmVolume)) _bgmVolume = 0.35;

  let _bgmPlaying = false;
  let _bgmTimer = null;
  let _bgmMasterGain = null;
  let _bgmStep = 0;

  // 샘플 버퍼 캐시
  const _sampleBuffers = Object.create(null);
  const _samplePromises = Object.create(null);
  let _preferOgg = null;
  let _preloadStarted = false;

  function _canPlayOgg() {
    if (_preferOgg !== null) return _preferOgg;
    try {
      const a = document.createElement('audio');
      _preferOgg = !!(a && typeof a.canPlayType === 'function' && a.canPlayType('audio/ogg; codecs="vorbis"') !== '');
    } catch (_) {
      _preferOgg = false;
    }
    return _preferOgg;
  }

  function _getCtx() {
    if (!_ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        _ctx = new AudioCtx();
      }
    }
    if (_ctx && _ctx.state === 'suspended') {
      _ctx.resume().catch(() => {});
    }
    return _ctx;
  }

  function _getSfxBus(ctx) {
    if (!ctx) return null;
    if (!_sfxBus) {
      _sfxBus = ctx.createGain();
      _sfxBus.gain.setValueAtTime(1.0, ctx.currentTime);
      try {
        _sfxLimiter = ctx.createDynamicsCompressor();
        _sfxLimiter.threshold.setValueAtTime(-6, ctx.currentTime);
        _sfxLimiter.knee.setValueAtTime(10, ctx.currentTime);
        _sfxLimiter.ratio.setValueAtTime(4, ctx.currentTime);
        _sfxLimiter.attack.setValueAtTime(0.003, ctx.currentTime);
        _sfxLimiter.release.setValueAtTime(0.09, ctx.currentTime);
        _sfxBus.connect(_sfxLimiter);
        _sfxLimiter.connect(ctx.destination);
      } catch (_) {
        _sfxBus.connect(ctx.destination);
      }
    }
    return _sfxBus;
  }

  function _fetchAndDecode(ctx, url) {
    return fetch(url, { cache: 'force-cache' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((ab) => new Promise((resolve, reject) => {
        try {
          const p = ctx.decodeAudioData(ab, resolve, reject);
          if (p && typeof p.then === 'function') p.then(resolve, reject);
        } catch (err) {
          reject(err);
        }
      }));
  }

  function _loadSample(id) {
    if (_sampleBuffers[id]) return Promise.resolve(_sampleBuffers[id]);
    if (_samplePromises[id]) return _samplePromises[id];
    const ctx = _getCtx();
    if (!ctx || typeof fetch !== 'function') return Promise.resolve(null);

    const exts = _canPlayOgg() ? ['ogg', 'mp3'] : ['mp3', 'ogg'];
    const attempt = (idx) => {
      if (idx >= exts.length) return Promise.resolve(null);
      const url = `${SFX_BASE}${id}.${exts[idx]}?v=${SFX_ASSET_VER}`;
      return _fetchAndDecode(ctx, url)
        .then((buf) => {
          _sampleBuffers[id] = buf;
          return buf;
        })
        .catch(() => attempt(idx + 1));
    };

    _samplePromises[id] = attempt(0).then((buf) => {
      if (!buf) delete _samplePromises[id];
      return buf;
    });
    return _samplePromises[id];
  }

  function preloadAll() {
    if (_preloadStarted) return;
    _preloadStarted = true;
    SAMPLE_IDS.forEach((id) => { _loadSample(id); });
  }

  /**
   * 샘플 재생 헬퍼
   * @returns {boolean} 샘플 버퍼로 즉시 재생되었으면 true (미로드 시 false -> 따뜻한 합성 폴백)
   */
  function _playSample(id, opts) {
    if (_sfxMuted || _sfxVolume <= 0) return true;
    const ctx = _getCtx();
    if (!ctx) return true;
    const buf = _sampleBuffers[id];
    if (!buf) {
      _loadSample(id);
      return false;
    }

    try {
      const o = opts || {};
      const now = ctx.currentTime + (o.delay || 0);
      const rate = o.rate || 1.0;
      const jitter = o.jitter || 0;
      const finalRate = Math.max(0.45, Math.min(2.6, jitter ? rate * (1 + (Math.random() * 2 - 1) * jitter) : rate));
      const vol = Math.max(0, Math.min(1.5, (o.gain !== undefined ? o.gain : 0.9) * _sfxVolume));
      if (vol <= 0.001) return true;

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.setValueAtTime(finalRate, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, now);

      let outNode = src;
      if (o.lowpass || o.highpass || o.bandpass) {
        const flt = ctx.createBiquadFilter();
        if (o.bandpass) {
          flt.type = 'bandpass';
          flt.frequency.setValueAtTime(o.bandpass, now);
          flt.Q.setValueAtTime(o.q || 1.2, now);
        } else if (o.highpass) {
          flt.type = 'highpass';
          flt.frequency.setValueAtTime(o.highpass, now);
        } else {
          flt.type = 'lowpass';
          flt.frequency.setValueAtTime(o.lowpass, now);
        }
        outNode.connect(flt);
        outNode = flt;
      }

      outNode.connect(g);
      g.connect(_getSfxBus(ctx));

      const offset = o.offset ? Math.max(0, Math.min(buf.duration - 0.02, o.offset)) : 0;
      if (o.duration) {
        const dur = Math.max(0.025, Math.min(o.duration, (buf.duration - offset) / finalRate));
        const fadeStart = now + Math.max(0.01, dur - 0.028);
        g.gain.setValueAtTime(vol, fadeStart);
        g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        src.start(now, offset, dur * finalRate + 0.01);
        src.stop(now + dur + 0.02);
      } else {
        src.start(now, offset);
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  // 따뜻한 공명 합성 헬퍼 (폴백 & 보조음 전용 — 거친 sawtooth/square 없음)
  function _warmTone(ctx, start, freq, endFreq, dur, peakVol, type = 'sine', cutoff = 2600) {
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();

    osc.type = type === 'sawtooth' || type === 'square' ? 'triangle' : type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), start + dur * 0.9);
    }
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(cutoff, start);

    const safePeak = Math.max(0.0002, peakVol * _sfxVolume);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(safePeak, start + Math.min(0.012, dur * 0.22));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

    osc.connect(lp);
    lp.connect(g);
    g.connect(_getSfxBus(ctx));
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  function _warmNoise(ctx, start, freqStart, freqEnd, dur, peakVol, q = 1.3) {
    const noise = _getNoiseBuffer(ctx);
    if (!noise) return;
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freqStart, start);
    if (freqEnd && freqEnd !== freqStart) {
      bp.frequency.exponentialRampToValueAtTime(Math.max(120, freqEnd), start + dur);
    }
    bp.Q.setValueAtTime(q, start);
    const g = ctx.createGain();
    const safePeak = Math.max(0.0002, peakVol * _sfxVolume);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(safePeak, start + Math.min(0.006, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    nSrc.connect(bp);
    bp.connect(g);
    g.connect(_getSfxBus(ctx));
    nSrc.start(start);
    nSrc.stop(start + dur + 0.015);
  }

  function _unlock() {
    const ctx = _getCtx();
    preloadAll();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().then(() => {
        if (!_bgmMuted && !_bgmPlaying) startBgm();
      }).catch(() => {});
    } else {
      if (!_bgmMuted && !_bgmPlaying) startBgm();
    }
  }
  window.addEventListener('click', _unlock, { once: true, passive: true });
  window.addEventListener('keydown', _unlock, { once: true, passive: true });
  window.addEventListener('touchstart', _unlock, { once: true, passive: true });
  window.addEventListener('pointerdown', _unlock, { once: true, passive: true });

  /* ═══════════════════════════════════════════════════════════════════
     BGM 신디사이저 엔진 (브라이트 시티팝 아케이드 라운지 그루브)
     ═══════════════════════════════════════════════════════════════════ */
  let _currentTrack = 'lobby';
  let _baseInterval = 138;
  let _currentInterval = 138;
  let _bgmFilter = null;
  let _bgmDelayL = null;
  let _bgmDelayR = null;
  let _bgmWetGain = null;
  let _nextNoteTime = 0;

  function _midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  const LOBBY_LEAD_MIDI = [
    74, 0, 78, 0, 81, 0, 79, 78, 0, 74, 76, 78, 81, 0, 0, 0,
    79, 0, 78, 0, 76, 0, 74, 76, 0, 71, 74, 76, 78, 0, 0, 0,
    76, 0, 78, 0, 81, 0, 78, 0, 76, 0, 74, 0, 73, 0, 74, 0,
    78, 0, 0, 76, 74, 0, 71, 0, 69, 0, 71, 74, 0, 76, 78, 0,
    79, 0, 0, 78, 76, 0, 74, 71, 67, 0, 69, 71, 74, 0, 76, 0,
    78, 0, 79, 0, 81, 0, 83, 0, 81, 0, 78, 0, 76, 0, 74, 0,
    78, 0, 0, 0, 0, 0, 76, 74, 76, 0, 78, 0, 81, 0, 78, 74,
    76, 0, 0, 74, 72, 0, 0, 0, 74, 0, 76, 0, 78, 0, 0, 0
  ];

  const LOBBY_BASS_MIDI = [
    43, 0, 0, 0, 0, 0, 50, 0, 43, 0, 0, 43, 47, 0, 50, 0,
    45, 0, 0, 0, 0, 0, 52, 0, 45, 0, 0, 45, 49, 0, 52, 0,
    42, 0, 0, 0, 0, 0, 49, 0, 42, 0, 0, 42, 45, 0, 49, 0,
    47, 0, 0, 0, 0, 0, 54, 0, 47, 0, 0, 47, 50, 0, 45, 0,
    40, 0, 0, 0, 0, 0, 47, 0, 40, 0, 0, 40, 43, 0, 47, 0,
    45, 0, 0, 0, 0, 0, 52, 0, 45, 0, 0, 45, 43, 0, 42, 0,
    38, 0, 0, 0, 0, 0, 45, 0, 38, 0, 0, 38, 42, 0, 45, 0,
    45, 0, 0, 0, 0, 0, 52, 0, 50, 0, 0, 50, 45, 0, 42, 0
  ];

  const LOBBY_CHORD_VOICINGS = [
    [59, 62, 66, 69],
    [61, 64, 67, 71],
    [57, 59, 61, 64],
    [57, 61, 62, 66],
    [59, 62, 66, 67],
    [61, 64, 66, 67],
    [57, 61, 64, 66],
    [60, 64, 66, 71]
  ];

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

  let _noiseBuffer = null;
  function _getNoiseBuffer(ctx) {
    if (_noiseBuffer) return _noiseBuffer;
    const bufferSize = Math.floor(ctx.sampleRate * 0.08);
    _noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = _noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      output[i] = Math.random() * 2 - 1;
    }
    return _noiseBuffer;
  }

  function _ensureBgmBus(ctx) {
    if (!_bgmFilter) {
      _bgmFilter = ctx.createBiquadFilter();
      _bgmFilter.type = 'lowpass';
      _bgmFilter.frequency.setValueAtTime(1950, ctx.currentTime);
      _bgmFilter.Q.setValueAtTime(0.45, ctx.currentTime);
    }
    if (!_bgmMasterGain) {
      _bgmMasterGain = ctx.createGain();
      _bgmFilter.connect(_bgmMasterGain);
      _bgmMasterGain.connect(ctx.destination);

      try {
        _bgmDelayL = ctx.createDelay(1.0);
        _bgmDelayR = ctx.createDelay(1.0);
        _bgmDelayL.delayTime.setValueAtTime(0.23, ctx.currentTime);
        _bgmDelayR.delayTime.setValueAtTime(0.31, ctx.currentTime);

        const echoTone = ctx.createBiquadFilter();
        echoTone.type = 'lowpass';
        echoTone.frequency.setValueAtTime(1350, ctx.currentTime);

        const fbGain = ctx.createGain();
        fbGain.gain.setValueAtTime(0.24, ctx.currentTime);

        _bgmWetGain = ctx.createGain();
        _bgmWetGain.gain.setValueAtTime(0.18, ctx.currentTime);

        _bgmFilter.connect(_bgmDelayL);
        _bgmDelayL.connect(_bgmDelayR);
        _bgmDelayR.connect(echoTone);
        echoTone.connect(fbGain);
        fbGain.connect(_bgmDelayL);
        echoTone.connect(_bgmWetGain);
        _bgmWetGain.connect(_bgmMasterGain);
      } catch (_) {}
    }
  }

  function startBgm(track = 'lobby') {
    if (_bgmMuted) {
      _currentTrack = track;
      return;
    }
    const ctx = _getCtx();
    if (!ctx) return;

    if (_bgmPlaying && _currentTrack === track) return;

    stopBgm();
    _currentTrack = track;
    _bgmPlaying = true;
    _bgmStep = 0;

    _baseInterval = (track === 'wordchain') ? 132 : 138;
    _currentInterval = _baseInterval;

    _ensureBgmBus(ctx);
    const cutoff = (track === 'wordchain') ? 2400 : 2250;
    _bgmFilter.frequency.setValueAtTime(cutoff, ctx.currentTime);
    _bgmMasterGain.gain.setTargetAtTime(_bgmVolume * 0.26, ctx.currentTime, 0.06);

    _nextNoteTime = ctx.currentTime + 0.04;
    _scheduleBgmAhead();
    _startBgmLoop();
  }

  function _startBgmLoop() {
    if (_bgmTimer) clearInterval(_bgmTimer);
    _bgmTimer = setInterval(_scheduleBgmAhead, 25);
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
    if (!_bgmPlaying || _bgmMuted) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const ctx = _getCtx();
    if (!ctx) return;

    if (_nextNoteTime < ctx.currentTime - 0.2) {
      _nextNoteTime = ctx.currentTime + 0.03;
    }

    const lookaheadSec = 0.12;
    while (_nextNoteTime < ctx.currentTime + lookaheadSec) {
      const stepDur = _currentInterval / 1000;
      const isOdd = (_bgmStep % 2 === 1);
      const swingOffset = (_currentTrack === 'lobby' && isOdd) ? (stepDur * 0.06) : 0;
      _scheduleBgmStep(_bgmStep, _nextNoteTime + swingOffset, stepDur);
      _nextNoteTime += stepDur;
      _bgmStep++;
    }
  }

  function _scheduleBgmStep(step, t, stepDur) {
    const ctx = _ctx;
    if (!ctx || !_bgmFilter) return;

    try {
      const isWordchain = (_currentTrack === 'wordchain');
      const leadArr = isWordchain ? WORDCHAIN_LEAD_MIDI : LOBBY_LEAD_MIDI;
      const bassArr = isWordchain ? WORDCHAIN_BASS_MIDI : LOBBY_BASS_MIDI;
      const chordArr = isWordchain ? WORDCHAIN_CHORD_VOICINGS : LOBBY_CHORD_VOICINGS;

      const idx = step % leadArr.length;
      const barStep = step % 16;
      const barIdx = Math.floor(idx / 16) % chordArr.length;

      const leadMidi = leadArr[idx];
      if (leadMidi > 0) {
        const freq = _midiToFreq(leadMidi);
        let restSteps = 0;
        while (restSteps < 6 && leadArr[(idx + 1 + restSteps) % leadArr.length] === 0) {
          restSteps++;
        }
        const dur = isWordchain
          ? Math.max(0.22, stepDur * (1.2 + restSteps * 0.45))
          : Math.max(0.45, stepDur * (2.2 + restSteps * 0.72));

        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const g1 = ctx.createGain();
        const g2 = ctx.createGain();

        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(freq, t);
        osc2.type = isWordchain ? 'sine' : 'triangle';
        osc2.frequency.setValueAtTime(freq * 1.0018, t);

        const peak1 = isWordchain ? 0.14 : 0.18;
        const peak2 = isWordchain ? 0.05 : 0.055;
        const attack = isWordchain ? 0.012 : 0.014;

        g1.gain.setValueAtTime(0.0001, t);
        g1.gain.linearRampToValueAtTime(peak1, t + attack);
        g1.gain.exponentialRampToValueAtTime(0.0001, t + dur);

        g2.gain.setValueAtTime(0.0001, t);
        g2.gain.linearRampToValueAtTime(peak2, t + attack + 0.004);
        g2.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.65);

        osc1.connect(g1);
        osc2.connect(g2);
        g1.connect(_bgmFilter);
        g2.connect(_bgmFilter);

        osc1.start(t);
        osc2.start(t);
        osc1.stop(t + dur + 0.03);
        osc2.stop(t + dur * 0.85 + 0.03);

        if (!isWordchain) {
          const bellOsc = ctx.createOscillator();
          const bellGain = ctx.createGain();
          bellOsc.type = 'sine';
          bellOsc.frequency.setValueAtTime(freq * 2, t);
          bellGain.gain.setValueAtTime(0.0001, t);
          bellGain.gain.linearRampToValueAtTime(0.022, t + 0.008);
          bellGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
          bellOsc.connect(bellGain);
          bellGain.connect(_bgmFilter);
          bellOsc.start(t);
          bellOsc.stop(t + 0.18);
        }
      }

      if (barStep === 0 || barStep === 8) {
        const voicing = chordArr[barIdx];
        const chordDur = isWordchain ? (stepDur * 7.8) : (stepDur * 10.5);
        voicing.forEach((m, vIdx) => {
          const cOsc = ctx.createOscillator();
          const cGain = ctx.createGain();
          cOsc.type = 'sine';
          cOsc.frequency.setValueAtTime(_midiToFreq(m), t);

          const peak = (barStep === 0 ? 0.055 : 0.038);
          const onset = t + vIdx * 0.014;
          cGain.gain.setValueAtTime(0.0001, onset);
          cGain.gain.linearRampToValueAtTime(peak, onset + 0.055);
          cGain.gain.exponentialRampToValueAtTime(0.0001, onset + chordDur);

          cOsc.connect(cGain);
          cGain.connect(_bgmFilter);
          cOsc.start(onset);
          cOsc.stop(onset + chordDur + 0.04);
        });
      }

      const bassMidi = bassArr[step % bassArr.length];
      if (bassMidi > 0) {
        const bFreq = _midiToFreq(bassMidi);
        const bOsc = ctx.createOscillator();
        const bGain = ctx.createGain();
        const bDur = isWordchain ? (stepDur * 1.45) : (stepDur * 2.4);

        bOsc.type = 'sine';
        bOsc.frequency.setValueAtTime(bFreq, t);
        bGain.gain.setValueAtTime(0.0001, t);
        bGain.gain.linearRampToValueAtTime(isWordchain ? 0.24 : 0.23, t + 0.018);
        bGain.gain.exponentialRampToValueAtTime(0.0001, t + bDur);

        bOsc.connect(bGain);
        bGain.connect(_bgmFilter);
        bOsc.start(t);
        bOsc.stop(t + bDur + 0.03);
      }

      const isKick = isWordchain ? (barStep % 4 === 0) : (barStep === 0 || barStep === 6 || barStep === 8 || barStep === 11);
      if (isKick) {
        const kOsc = ctx.createOscillator();
        const kGain = ctx.createGain();
        kOsc.type = 'sine';
        kOsc.frequency.setValueAtTime(98, t);
        kOsc.frequency.exponentialRampToValueAtTime(46, t + 0.085);

        const kickVol = isWordchain ? 0.16 : (barStep === 11 ? 0.08 : 0.14);
        kGain.gain.setValueAtTime(0.0001, t);
        kGain.gain.linearRampToValueAtTime(kickVol, t + 0.007);
        kGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.105);

        kOsc.connect(kGain);
        kGain.connect(_bgmMasterGain);
        kOsc.start(t);
        kOsc.stop(t + 0.12);
      }

      if (barStep === 4 || barStep === 12) {
        if (!isWordchain) {
          const rimOsc = ctx.createOscillator();
          const rimGain = ctx.createGain();
          rimOsc.type = 'triangle';
          rimOsc.frequency.setValueAtTime(860, t);
          rimOsc.frequency.exponentialRampToValueAtTime(420, t + 0.025);
          rimGain.gain.setValueAtTime(0.0001, t);
          rimGain.gain.linearRampToValueAtTime(0.055, t + 0.003);
          rimGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);
          rimOsc.connect(rimGain);
          rimGain.connect(_bgmMasterGain);
          rimOsc.start(t);
          rimOsc.stop(t + 0.04);
        }
        const noise = _getNoiseBuffer(ctx);
        if (noise) {
          const nSrc = ctx.createBufferSource();
          nSrc.buffer = noise;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(1650, t);
          bp.Q.setValueAtTime(0.85, t);

          const nGain = ctx.createGain();
          nGain.gain.setValueAtTime(0.0001, t);
          nGain.gain.linearRampToValueAtTime(isWordchain ? 0.048 : 0.022, t + 0.006);
          nGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.068);

          nSrc.connect(bp);
          bp.connect(nGain);
          nGain.connect(_bgmMasterGain);
          nSrc.start(t);
          nSrc.stop(t + 0.08);
        }
      }

      const isHat = isWordchain ? ((barStep % 4 === 2) || (barStep % 2 === 0 && !isKick)) : (barStep % 2 === 0);
      if (isHat) {
        const noise = _getNoiseBuffer(ctx);
        if (noise) {
          const hSrc = ctx.createBufferSource();
          hSrc.buffer = noise;
          const hp = ctx.createBiquadFilter();
          hp.type = 'highpass';
          hp.frequency.setValueAtTime(5200, t);

          const hGain = ctx.createGain();
          const hatVol = isWordchain ? 0.022 : 0.013;
          hGain.gain.setValueAtTime(0.0001, t);
          hGain.gain.linearRampToValueAtTime(hatVol, t + 0.004);
          hGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);

          hSrc.connect(hp);
          hp.connect(hGain);
          hGain.connect(_bgmMasterGain);
          hSrc.start(t);
          hSrc.stop(t + 0.038);
        }
      }
    } catch (_) {}
  }

  function stopBgm() {
    _bgmPlaying = false;
    if (_bgmTimer) {
      clearInterval(_bgmTimer);
      _bgmTimer = null;
    }
  }

  function setBgmVolume(val) {
    _bgmVolume = Math.max(0, Math.min(1, parseFloat(val)));
    localStorage.setItem('arcade_bgm_vol', _bgmVolume);
    if (_bgmMasterGain && _ctx) {
      _bgmMasterGain.gain.setTargetAtTime(_bgmMuted ? 0 : _bgmVolume * 0.26, _ctx.currentTime, 0.04);
    }
    if (_bgmVolume > 0 && !_bgmMuted && !_bgmPlaying) {
      startBgm(_currentTrack);
    }
  }

  function setSfxVolume(val) {
    _sfxVolume = Math.max(0, Math.min(1, parseFloat(val)));
    localStorage.setItem('arcade_sfx_vol', _sfxVolume);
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
    return _sfxMuted;
  }

  /* ═══════════════════════════════════════════════════════════════════
     핵심 UI & 공용 효과음 (GachiArcade-SFX 샘플 연동)
     ═══════════════════════════════════════════════════════════════════ */
  function playClick() {
    if (_playSample('gomoku', { rate: 1.48, gain: 0.22, duration: 0.065, jitter: 0.04, highpass: 360 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      _warmTone(ctx, now, 620, 290, 0.036, 0.08, 'sine', 1800);
    } catch (_) {}
  }

  function playReady() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      _playSample('gomoku', { rate: 1.25, gain: 0.26, duration: 0.075 });
      _warmTone(ctx, now, 523.25, 783.99, 0.11, 0.13, 'sine', 2400);
    } catch (_) {}
  }

  function playStart() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.50];
      notes.forEach((freq, idx) => {
        _warmTone(ctx, now + idx * 0.06, freq, freq, 0.19, 0.13, 'sine', 2800);
      });
    } catch (_) {}
  }

  function playCountdown(num) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      if (num === 0) return; // 시작 팡파레는 playStart가 담당
      const freq = num === 1 ? 880 : (num === 2 ? 659.25 : 523.25);
      _warmTone(ctx, now, freq, freq * 0.98, 0.12, 0.13, 'sine', 2200);
    } catch (_) {}
  }

  function playChat() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      _warmTone(ctx, now, 587.33, 783.99, 0.075, 0.07, 'sine', 1900);
    } catch (_) {}
  }

  function playStone() {
    if (_playSample('gomoku', { gain: 0.92, jitter: 0.035 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      _warmTone(ctx, now, 340, 95, 0.05, 0.22, 'triangle', 1600);
      _warmNoise(ctx, now, 1800, 900, 0.025, 0.14, 2.0);
    } catch (_) {}
  }

  function playApplePop() {
    if (_playSample('apple', { gain: 0.88, jitter: 0.045 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      _warmTone(ctx, now, 340, 880, 0.085, 0.16, 'sine', 2400);
    } catch (_) {}
  }

  function playTypeKey() {
    if (_playSample('gomoku', { rate: 1.65, gain: 0.15, duration: 0.042, jitter: 0.09, highpass: 500 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const freq = 980 + Math.random() * 240;
      _warmTone(ctx, now, freq, 420, 0.024, 0.055, 'triangle', 2000);
    } catch (_) {}
  }

  function playWordSubmit() {
    if (_playSample('correct', { gain: 0.85 })) return;
    playDing();
  }

  function playBaskinPick() {
    if (_playSample('gomoku', { rate: 1.18, gain: 0.55, duration: 0.09, jitter: 0.03 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      _warmTone(ctx, ctx.currentTime, 520, 740, 0.065, 0.14, 'sine', 2200);
    } catch (_) {}
  }

  function playWin() {
    if (_playSample('win', { gain: 0.85 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.50, 783.99, 1046.50].forEach((freq, idx) => {
        _warmTone(ctx, now + idx * 0.08, freq, freq, 0.22, 0.15, 'triangle', 2600);
      });
    } catch (_) {}
  }

  function playLose() {
    if (_playSample('lose', { gain: 0.82 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [440, 392, 349.23, 293.66].forEach((freq, idx) => {
        _warmTone(ctx, now + idx * 0.11, freq, freq * 0.96, 0.22, 0.14, 'triangle', 1400);
      });
    } catch (_) {}
  }

  function playError() {
    if (_playSample('wrong', { gain: 0.82 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [210, 165].forEach((freq, idx) => {
        _warmTone(ctx, now + idx * 0.09, freq, freq * 0.88, 0.12, 0.16, 'triangle', 900);
      });
    } catch (_) {}
  }

  function playTestSample() {
    if (_playSample('turn', { gain: 0.85 })) return;
    playTurnNotify();
  }

  /* ═══════════════════════════════════════════════════════════════════
     윷놀이 & 캐치마인드 효과음 (따뜻한 목재/마림바/샘플 기반)
     ═══════════════════════════════════════════════════════════════════ */
  function playYutThrow() {
    if (_playSample('dice', { rate: 0.80, gain: 0.88, lowpass: 2400 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [0, 0.05, 0.11, 0.19, 0.28].forEach((t, i) => {
        _warmTone(ctx, now + t, 280 + i * 55, 110, 0.055, 0.18, 'triangle', 1400);
      });
    } catch (_) {}
  }

  function playYutResult(key) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      if (key === 'yut' || key === 'mo') {
        if (_playSample('win', { rate: key === 'mo' ? 1.06 : 1.0, gain: 0.78 })) return;
        [523.25, 659.25, 783.99, 1046.50].forEach((freq, idx) => {
          _warmTone(ctx, now + idx * 0.065, freq, freq, 0.26, 0.16, 'triangle', 2600);
        });
      } else if (key === 'backdo') {
        if (_playSample('wrong', { rate: 1.08, gain: 0.65, duration: 0.36 })) return;
        _warmTone(ctx, now, 390, 210, 0.22, 0.15, 'triangle', 1100);
      } else if (key === 'nak') {
        if (_playSample('lose', { rate: 0.96, gain: 0.70 })) return;
        [392.0, 311.13, 261.63].forEach((freq, idx) => {
          _warmTone(ctx, now + idx * 0.12, freq, freq * 0.92, 0.19, 0.15, 'triangle', 1200);
        });
      } else {
        const stepsMap = { do: [523.25], gae: [523.25, 659.25], geol: [523.25, 659.25, 783.99] };
        const notes = stepsMap[key] || [523.25, 659.25];
        notes.forEach((freq, idx) => {
          _warmTone(ctx, now + idx * 0.07, freq, freq, 0.18, 0.15, 'sine', 2400);
        });
      }
    } catch (_) {}
  }

  function playPieceSelect() {
    if (_playSample('gomoku', { rate: 1.24, gain: 0.42, duration: 0.075, jitter: 0.04 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      _warmTone(ctx, ctx.currentTime, 620, 820, 0.055, 0.12, 'sine', 2200);
    } catch (_) {}
  }

  function playPieceMove() {
    if (_playSample('gomoku', { rate: 0.92, gain: 0.85, jitter: 0.04 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      _warmTone(ctx, ctx.currentTime, 380, 150, 0.07, 0.19, 'triangle', 1400);
    } catch (_) {}
  }

  function playPieceCatch() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const playedCol = _playSample('collision', { gain: 0.88, jitter: 0.04 });
    const playedOk = _playSample('correct', { delay: 0.075, gain: 0.70, rate: 1.04 });
    if (playedCol && playedOk) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      if (!playedCol) _warmTone(ctx, now, 280, 85, 0.11, 0.22, 'triangle', 1100);
      if (!playedOk) {
        [659.25, 880, 1046.5].forEach((freq, idx) => {
          _warmTone(ctx, now + 0.08 + idx * 0.055, freq, freq, 0.16, 0.14, 'sine', 2600);
        });
      }
    } catch (_) {}
  }

  function playPieceStack() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ok = _playSample('gomoku', { rate: 0.96, gain: 0.72 });
    _playSample('gomoku', { rate: 1.2, delay: 0.055, gain: 0.65 });
    const ctx = _getCtx();
    if (ctx) {
      try {
        const now = ctx.currentTime;
        [523.25, 659.25, 783.99].forEach((freq, idx) => {
          _warmTone(ctx, now + 0.04 + idx * 0.05, freq, freq, 0.15, ok ? 0.09 : 0.14, 'sine', 2400);
        });
      } catch (_) {}
    }
  }

  function playPieceGoal() {
    if (_playSample('correct', { rate: 1.08, gain: 0.92 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.50, 1318.51].forEach((freq, idx) => {
        _warmTone(ctx, now + idx * 0.065, freq, freq, 0.24, 0.16, 'triangle', 2800);
      });
    } catch (_) {}
  }

  function playDing() {
    if (_playSample('correct', { gain: 0.88 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [880, 1174.66].forEach((freq, idx) => {
        _warmTone(ctx, now + idx * 0.09, freq, freq, 0.24, 0.15, 'sine', 2800);
      });
    } catch (_) {}
  }

  function playTick() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      _warmTone(ctx, ctx.currentTime, 820, 620, 0.04, 0.09, 'triangle', 1800);
    } catch (_) {}
  }

  /* ═══════════════════════════════════════════════════════════════════
     주사위 3D (요트 다이스 · 윷놀이 물리 충돌)
     ═══════════════════════════════════════════════════════════════════ */
  function playDiceAlign(step = 0) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const freqs = [440, 523.25, 587.33, 659.25, 783.99];
      const f = freqs[step % freqs.length] || 523.25;
      _playSample('gomoku', { rate: 1.0 + (step % 5) * 0.08, gain: 0.35, duration: 0.07 });
      _warmTone(ctx, ctx.currentTime, f, f * 1.02, 0.13, 0.11, 'sine', 2400);
    } catch (_) {}
  }

  let _lastDiceRattleAt = 0;
  function playDiceRattle(intensity = 0.65) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const nowMs = Date.now();
    if (nowMs - _lastDiceRattleAt < 65) return;
    _lastDiceRattleAt = nowMs;

    const clamped = Math.max(0.2, Math.min(1.0, intensity));
    const offset = Math.random() * 0.45;
    if (_playSample('dice', { offset, duration: 0.11, gain: 0.42 * clamped, jitter: 0.08 })) return;

    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      for (let i = 0; i < 2; i++) {
        _warmTone(ctx, now + i * 0.028, 420 + Math.random() * 200, 210, 0.04, 0.11 * clamped, 'triangle', 1700);
      }
    } catch (_) {}
  }

  function playDicePour() {
    if (_playSample('dice', { gain: 0.92, jitter: 0.03 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      _warmNoise(ctx, ctx.currentTime, 560, 1400, 0.22, 0.16, 1.5);
    } catch (_) {}
  }

  let _lastDiceHitAt = 0;
  function playDiceHit(velocity = 0.6, surface = 'felt') {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const nowMs = Date.now();
    if (nowMs - _lastDiceHitAt < 28) return;
    _lastDiceHitAt = nowMs;

    const v = Math.max(0.14, Math.min(1.0, velocity));
    if (surface === 'dice') {
      if (_playSample('collision', { rate: 1.28, gain: 0.62 * v, duration: 0.1, jitter: 0.09 })) return;
    } else if (surface === 'wood') {
      if (_playSample('gomoku', { rate: 1.06, gain: 0.68 * v, jitter: 0.08 })) return;
    } else {
      if (_playSample('gomoku', { rate: 0.78, gain: 0.60 * v, lowpass: 1400, jitter: 0.07 })) return;
    }

    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const base = surface === 'dice' ? 1650 : (surface === 'wood' ? 680 : 340);
      _warmTone(ctx, ctx.currentTime, base, base * 0.42, 0.048, 0.14 * v, 'triangle', 1800);
    } catch (_) {}
  }

  function playComboAnnouncement(isYacht = false) {
    if (isYacht) {
      if (_playSample('win', { rate: 1.04, gain: 0.85 })) return;
    } else {
      if (_playSample('correct', { gain: 0.86 })) return;
    }
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const notes = isYacht ? [523.25, 659.25, 783.99, 1046.50] : [440, 554.37, 659.25, 880];
      notes.forEach((freq, i) => {
        _warmTone(ctx, now + i * 0.07, freq, freq, 0.28, 0.16, 'triangle', 2600);
      });
    } catch (_) {}
  }

  /* ═══════════════════════════════════════════════════════════════════
     알까기 효과음 (collision + gomoku 샘플 중심)
     ═══════════════════════════════════════════════════════════════════ */
  function playAlkkagiFlick(powerRatio = 0.5) {
    const p = Math.max(0.15, Math.min(1.0, powerRatio));
    if (_playSample('gomoku', { rate: 0.85 + p * 0.35, gain: 0.32 + p * 0.48, jitter: 0.04 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      _warmTone(ctx, ctx.currentTime, 210 + p * 260, 85, 0.08, 0.22 * p, 'triangle', 1400);
    } catch (_) {}
  }

  function playAlkkagiHit(impactSpeed = 1.0) {
    const spd = Math.max(0.15, Math.min(2.0, impactSpeed));
    const gain = Math.min(1.05, 0.24 + spd * 0.56);
    const lp = 1500 + Math.min(1.0, spd) * 2600;
    if (_playSample('collision', { gain, jitter: 0.06, lowpass: lp })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const k = Math.min(1.0, spd);
      _warmTone(ctx, now, 660, 170, 0.045, 0.22 * k, 'sine', 2200);
      _warmTone(ctx, now, 250, 90, 0.06, 0.18 * k, 'triangle', 1200);
    } catch (_) {}
  }

  function playAlkkagiFall() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      _warmTone(ctx, ctx.currentTime, 560, 130, 0.26, 0.20, 'sine', 1600);
    } catch (_) {}
  }

  function playAlkkagiSelect() {
    if (_playSample('gomoku', { rate: 0.78, gain: 0.36, duration: 0.075, lowpass: 1200 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      _warmTone(ctx, ctx.currentTime, 160, 62, 0.055, 0.18, 'triangle', 800);
    } catch (_) {}
  }

  /* ═══════════════════════════════════════════════════════════════════
     화투 / 섯다 / 블랙잭 효과음 (deal + collision + correct/wrong/win)
     ═══════════════════════════════════════════════════════════════════ */
  function playHwatuDeal() {
    if (_playSample('deal', { gain: 0.86, jitter: 0.06 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      _warmNoise(ctx, ctx.currentTime, 2200, 820, 0.08, 0.20, 1.3);
    } catch (_) {}
  }

  function playHwatuSnap() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const a = _playSample('collision', { rate: 1.12, gain: 0.72, duration: 0.1 });
    const b = _playSample('gomoku', { rate: 0.82, gain: 0.65, lowpass: 1500 });
    if (a || b) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      _warmTone(ctx, now, 1100, 170, 0.05, 0.24, 'triangle', 2200);
      _warmTone(ctx, now, 240, 70, 0.075, 0.20, 'sine', 900);
    } catch (_) {}
  }

  function playChipBet() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const a = _playSample('collision', { rate: 1.44, gain: 0.48, duration: 0.09, jitter: 0.05 });
    _playSample('collision', { rate: 1.62, delay: 0.045, gain: 0.36, duration: 0.08, jitter: 0.05 });
    if (a) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [2100, 2750].forEach((freq, idx) => {
        _warmTone(ctx, now + idx * 0.032, freq, freq * 0.78, 0.075, 0.12, 'sine', 3400);
      });
    } catch (_) {}
  }

  function playSeotdaFold() {
    if (_playSample('wrong', { rate: 0.84, gain: 0.56, duration: 0.42 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      _warmTone(ctx, ctx.currentTime, 340, 150, 0.22, 0.15, 'triangle', 1000);
    } catch (_) {}
  }

  function playSeotdaDdaeng() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    if (_playSample('correct', { rate: 1.02, gain: 0.92 })) {
      const ctx = _getCtx();
      if (ctx) {
        try {
          _warmTone(ctx, ctx.currentTime + 0.02, 523.25, 523.25, 0.45, 0.09, 'sine', 2000);
        } catch (_) {}
      }
      return;
    }
    playWin();
  }

  function playSeotdaGwang() {
    if (_playSample('win', { gain: 0.95 })) return;
    playWin();
  }

  function playSeotdaRematch() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [440, 466.16, 523.25].forEach((f, idx) => {
        _warmTone(ctx, now + idx * 0.12, f, f, 0.22, 0.15, 'triangle', 1600);
      });
    } catch (_) {}
  }

  /* ═══════════════════════════════════════════════════════════════════
     감정표현 이모지 4종 (은은하고 따뜻한 톤)
     ═══════════════════════════════════════════════════════════════════ */
  let _lastEmojiSfxAt = 0;
  function playEmoji(kind) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const nowMs = Date.now();
    if (nowMs - _lastEmojiSfxAt < 140) return;
    _lastEmojiSfxAt = nowMs;

    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      if (kind === 'laugh' || kind === '😂') {
        [784, 880, 1046.5].forEach((f, idx) => {
          _warmTone(ctx, now + idx * 0.055, f * 0.94, f, 0.075, 0.06, 'sine', 2100);
        });
      } else if (kind === 'angry' || kind === '😡') {
        _warmTone(ctx, now, 215, 145, 0.095, 0.08, 'triangle', 680);
        _warmTone(ctx, now + 0.085, 175, 118, 0.115, 0.08, 'triangle', 680);
      } else if (kind === 'surprise' || kind === '😮') {
        _warmTone(ctx, now, 380, 740, 0.09, 0.075, 'sine', 2000);
        _warmTone(ctx, now + 0.07, 720, 620, 0.1, 0.05, 'sine', 2000);
      } else if (kind === 'celebrate' || kind === '🎉') {
        [659.25, 783.99, 1046.5].forEach((f, idx) => {
          _warmTone(ctx, now + idx * 0.048, f, f, 0.2, 0.06, 'sine', 2200);
        });
      }
    } catch (_) {}
  }

  /* ═══════════════════════════════════════════════════════════════════
     타일 러미 (collision + gomoku 세라믹 타일 변조)
     ═══════════════════════════════════════════════════════════════════ */
  let _lastTileSlideTs = 0;

  function _playCeramicKnock(ctx, t, pitchScale = 1.0, volScale = 1.0) {
    const jitter = 0.96 + Math.random() * 0.08;
    const fBase = 980 * pitchScale * jitter;
    _warmTone(ctx, t, fBase, fBase * 0.45, 0.038, 0.16 * volScale, 'triangle', 2400);
    _warmNoise(ctx, t, 2300 * pitchScale * jitter, 1400, 0.02, 0.16 * volScale, 2.0);
  }

  function playTilePickup(isRemote = false) {
    const vol = isRemote ? 0.28 : 0.62;
    if (_playSample('gomoku', { rate: 1.28, gain: vol, duration: 0.075, jitter: 0.05 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try { _playCeramicKnock(ctx, ctx.currentTime, 1.24, vol); } catch (_) {}
  }

  function playTileGroupPickup(isRemote = false) {
    const scale = isRemote ? 0.45 : 0.85;
    const a = _playSample('collision', { rate: 1.16, gain: 0.64 * scale, duration: 0.12 });
    if (a) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      _playCeramicKnock(ctx, now, 1.05, 0.65 * scale);
      _playCeramicKnock(ctx, now + 0.042, 1.32, 0.78 * scale);
    } catch (_) {}
  }

  function playTileSlide(isRemote = false) {
    const ts = Date.now();
    if (ts - _lastTileSlideTs < 65) return;
    _lastTileSlideTs = ts;
    if (_playSample('gomoku', { rate: 1.56, gain: isRemote ? 0.12 : 0.22, duration: 0.045, jitter: 0.07, highpass: 600 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try { _playCeramicKnock(ctx, ctx.currentTime, 1.5, isRemote ? 0.14 : 0.24); } catch (_) {}
  }

  function playTileDrop(count = 1, isRemote = false) {
    const baseVol = isRemote ? 0.36 : 0.80;
    const clicks = Math.max(1, Math.min(3, count));
    let any = false;
    for (let i = 0; i < clicks; i++) {
      const sampleId = (i === 0 && clicks >= 2) ? 'collision' : 'gomoku';
      if (_playSample(sampleId, { delay: i * 0.032, rate: 0.94 + i * 0.09, gain: baseVol * (i === 0 ? 1 : 0.66), jitter: 0.05 })) {
        any = true;
      }
    }
    if (any) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      for (let i = 0; i < clicks; i++) {
        _playCeramicKnock(ctx, now + i * 0.028, 0.92 + i * 0.07, baseVol * (i === 0 ? 1 : 0.72));
      }
    } catch (_) {}
  }

  function playTileSort() {
    let any = false;
    for (let i = 0; i < 4; i++) {
      if (_playSample('gomoku', { delay: i * 0.042, rate: 0.95 + i * 0.12, gain: 0.42, duration: 0.07 })) any = true;
    }
    if (any) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      for (let i = 0; i < 5; i++) _playCeramicKnock(ctx, now + i * 0.034, 0.9 + i * 0.1, 0.56);
    } catch (_) {}
  }

  function playTileDraw() {
    const a = _playSample('deal', { gain: 0.58, rate: 0.96 });
    _playSample('gomoku', { delay: 0.05, rate: 1.15, gain: 0.50, duration: 0.07 });
    if (a) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      _playCeramicKnock(ctx, now, 0.85, 0.5);
      _playCeramicKnock(ctx, now + 0.06, 1.12, 0.78);
    } catch (_) {}
  }

  function playTileReset() {
    let any = false;
    for (let i = 0; i < 3; i++) {
      if (_playSample('gomoku', { delay: i * 0.04, rate: 1.24 - i * 0.14, gain: 0.48, duration: 0.075 })) any = true;
    }
    if (any) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      for (let i = 0; i < 3; i++) _playCeramicKnock(ctx, now + i * 0.038, 1.2 - i * 0.12, 0.62);
    } catch (_) {}
  }

  function playTileInvalid() {
    if (_playSample('wrong', { gain: 0.52, duration: 0.34 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try { _warmTone(ctx, ctx.currentTime, 220, 128, 0.12, 0.15, 'triangle', 1000); } catch (_) {}
  }

  function playTileCommit(isFirstMeld = false) {
    const a = _playSample('gomoku', { rate: 1.04, gain: 0.70 });
    const b = _playSample('correct', { delay: 0.04, rate: isFirstMeld ? 1.08 : 1.0, gain: isFirstMeld ? 0.85 : 0.62 });
    if (a || b) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const notes = isFirstMeld ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];
      notes.forEach((f, idx) => _warmTone(ctx, now + 0.02 + idx * 0.045, f, f, 0.2, 0.1, 'sine', 2400));
    } catch (_) {}
  }

  /* ═══════════════════════════════════════════════════════════════════
     턴 / 타이머 / 유틸 효과음 (turn 샘플 중심)
     ═══════════════════════════════════════════════════════════════════ */
  function playTurnNotify() {
    if (_playSample('turn', { gain: 0.86 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [783.99, 987.77].forEach((f, idx) => {
        _warmTone(ctx, now + idx * 0.075, f, f, 0.22, 0.12, 'sine', 2200);
      });
    } catch (_) {}
  }

  function playTimerUrgent(sec = 10) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      if (sec >= 6) {
        [987.77, 783.99].forEach((f, idx) => {
          _warmTone(ctx, now + idx * 0.085, f, f, 0.13, 0.13, 'triangle', 1900);
        });
      } else {
        const f = sec <= 3 ? 1108.73 : 880;
        _warmTone(ctx, now, f, f * 0.96, 0.08, sec <= 3 ? 0.13 : 0.095, 'triangle', 2000);
      }
    } catch (_) {}
  }

  function playPop() {
    if (_playSample('apple', { rate: 1.18, gain: 0.48, duration: 0.16, jitter: 0.06 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try { _warmTone(ctx, ctx.currentTime, 420, 820, 0.06, 0.12, 'sine', 2000); } catch (_) {}
  }

  function playWater() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      _warmTone(ctx, now, 340, 880, 0.075, 0.12, 'sine', 2000);
      _warmTone(ctx, now + 0.055, 760, 560, 0.085, 0.07, 'sine', 1800);
    } catch (_) {}
  }

  function playTrash() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try { _warmNoise(ctx, ctx.currentTime, 1500, 520, 0.1, 0.14, 1.4); } catch (_) {}
  }

  function playBomb() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    _playSample('wrong', { rate: 0.70, gain: 0.76, lowpass: 1100 });
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      _warmTone(ctx, now, 132, 38, 0.30, 0.28, 'triangle', 420);
      _warmNoise(ctx, now, 420, 120, 0.22, 0.20, 0.9);
    } catch (_) {}
  }

  /* ═══════════════════════════════════════════════════════════════════
     컬러원(UNO) / 원 체스 카드 효과음 (deal + correct/wrong 변조)
     ═══════════════════════════════════════════════════════════════════ */
  function _cardTone(ctx, t, freq, endFreq, dur, vol, type = 'triangle') {
    _warmTone(ctx, t, freq, endFreq || freq, dur, vol, type, 2400);
  }

  function playCardPlay(value = '', isRemote = false) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const scale = isRemote ? 0.56 : 0.85;
    const rateShift = (typeof value === 'number' && value >= 0 && value <= 9) ? (0.94 + value * 0.015) : 1.0;
    const played = _playSample('deal', { rate: rateShift, gain: scale, jitter: 0.04 });

    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      if (!played) _warmNoise(ctx, now, isRemote ? 1700 : 2300, 760, 0.075, 0.16 * scale, 1.3);

      if (value === 'wild4') {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
          _cardTone(ctx, now + idx * 0.036, f, f * 1.02, 0.16, 0.10 * scale, 'sine');
        });
      } else if (value === 'wild') {
        [523.25, 698.46, 880, 1174.66].forEach((f, idx) => {
          _cardTone(ctx, now + idx * 0.032, f, 0, 0.13, 0.085 * scale, 'sine');
        });
      } else if (value === 'draw2') {
        _playSample('deal', { delay: 0.075, rate: 1.08, gain: scale * 0.72 });
        _cardTone(ctx, now + 0.02, 420, 310, 0.12, 0.10 * scale, 'triangle');
      } else if (value === 'reverse') {
        _warmTone(ctx, now, 460, 820, 0.08, 0.10 * scale, 'sine', 2200);
        _warmTone(ctx, now + 0.06, 800, 440, 0.09, 0.09 * scale, 'sine', 2200);
      } else if (value === 'skip') {
        _cardTone(ctx, now, 620, 240, 0.095, 0.11 * scale, 'triangle');
      }
    } catch (_) {}
  }

  function playCardDeal() {
    let any = false;
    for (let i = 0; i < 4; i++) {
      if (_playSample('deal', { delay: i * 0.058, rate: 0.96 + i * 0.04, gain: 0.62, jitter: 0.04 })) any = true;
    }
    if (any) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      for (let i = 0; i < 5; i++) {
        _warmNoise(ctx, now + i * 0.052, 2200 + i * 90, 950, 0.045, 0.11, 1.4);
      }
    } catch (_) {}
  }

  function playCardDraw(count = 1) {
    const n = Math.max(1, Math.min(5, count));
    let any = false;
    for (let i = 0; i < n; i++) {
      if (_playSample('deal', { delay: i * 0.075, rate: 1.02 + i * 0.03, gain: 0.72, jitter: 0.05 })) any = true;
    }
    if (any) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      for (let i = 0; i < n; i++) {
        _warmNoise(ctx, now + i * 0.075, 1900, 2700, 0.06, 0.12, 1.4);
      }
    } catch (_) {}
  }

  function playCardPenalty(count = 2) {
    const n = Math.max(2, Math.min(4, count));
    let any = false;
    for (let i = 0; i < n; i++) {
      if (_playSample('deal', { delay: i * 0.07, rate: 0.88 - i * 0.03, gain: 0.66 })) any = true;
    }
    _playSample('wrong', { delay: 0.06, gain: 0.45, duration: 0.3 });
    if (any) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      for (let i = 0; i < n; i++) _cardTone(ctx, now + i * 0.07, 360 - i * 28, 220, 0.09, 0.12, 'triangle');
    } catch (_) {}
  }

  function playCardSort() {
    let any = false;
    for (let i = 0; i < 3; i++) {
      if (_playSample('deal', { delay: i * 0.038, rate: 1.05 + i * 0.08, gain: 0.48 })) any = true;
    }
    if (any) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99].forEach((f, i) => _cardTone(ctx, now + i * 0.032, f, f * 1.05, 0.065, 0.07, 'sine'));
    } catch (_) {}
  }

  function playCardSelect() {
    if (_playSample('deal', { rate: 1.24, gain: 0.42, duration: 0.085, jitter: 0.05 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try { _cardTone(ctx, ctx.currentTime, 740, 900, 0.04, 0.055, 'sine'); } catch (_) {}
  }

  function playCardPass() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      _cardTone(ctx, now, 520, 390, 0.08, 0.09, 'sine');
      _cardTone(ctx, now + 0.045, 390, 293.66, 0.085, 0.08, 'sine');
    } catch (_) {}
  }

  function playColorPick(color = '') {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const baseFreqMap = { red: 587.33, yellow: 659.25, green: 783.99, blue: 880 };
      const f = baseFreqMap[color] || 659.25;
      _cardTone(ctx, now, f, f * 1.22, 0.09, 0.11, 'sine');
      _cardTone(ctx, now + 0.045, f * 1.22, f * 1.48, 0.11, 0.09, 'sine');
    } catch (_) {}
  }

  function playUnoDanger() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [0, 0.11].forEach((offset) => {
        _cardTone(ctx, now + offset, 840, 720, 0.085, 0.10, 'triangle');
      });
    } catch (_) {}
  }

  function playUnoCatch() {
    const a = _playSample('collision', { gain: 0.72 });
    const b = _playSample('correct', { delay: 0.06, rate: 1.06, gain: 0.80 });
    if (a || b) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [659.25, 987.77, 1318.51].forEach((f, i) => _cardTone(ctx, now + i * 0.045, f, f, 0.14, 0.13, 'sine'));
    } catch (_) {}
  }

  function playUnoShout() {
    if (_playSample('correct', { rate: 1.14, gain: 0.90 })) return;
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [587.33, 880, 1174.66, 1567.98].forEach((f, idx) => _cardTone(ctx, now + idx * 0.042, f, 0, 0.2, 0.13, 'sine'));
    } catch (_) {}
  }

  function playStackBuild(stackCount = 2) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const tier = Math.min(8, Math.max(1, Math.floor(stackCount / 2)));
      const base = 420 + tier * 52;
      _cardTone(ctx, now, base, base * 1.32, 0.11, 0.12, 'triangle');
      _cardTone(ctx, now + 0.055, base * 1.32, base * 1.62, 0.13, 0.11, 'sine');
    } catch (_) {}
  }

  function playWinSound() {
    playWin();
  }

  return {
    preloadAll,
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
