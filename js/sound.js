/**
 * sound.js - Web Audio API 기반 무설치 초경량 사운드 & BGM 엔진
 * (외부 mp3 파일 다운로드 없이 0ms 즉각 반응하는 고품질 합성 효과음 및 감성 BGM)
 */
const Sound = (() => {
  'use strict';

  let _ctx = null;
  let _sfxMuted = localStorage.getItem('arcade_sfx_muted') === 'true';
  let _bgmMuted = localStorage.getItem('arcade_bgm_muted') === 'true';

  let _sfxVolume = parseFloat(localStorage.getItem('arcade_sfx_vol') || '0.7');
  let _bgmVolume = parseFloat(localStorage.getItem('arcade_bgm_vol') || '0.35');

  let _bgmPlaying = false;
  let _bgmTimer = null;
  let _bgmMasterGain = null;
  let _bgmStep = 0;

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

  function _unlock() {
    const ctx = _getCtx();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().then(() => {
        if (!_bgmMuted && !_bgmPlaying) {
          startBgm();
        }
      }).catch(() => {});
    } else {
      if (!_bgmMuted && !_bgmPlaying) {
        startBgm();
      }
    }
  }
  window.addEventListener('click', _unlock, { once: true, passive: true });
  window.addEventListener('keydown', _unlock, { once: true, passive: true });
  window.addEventListener('touchstart', _unlock, { once: true, passive: true });
  window.addEventListener('pointerdown', _unlock, { once: true, passive: true });

  /* ═══════════════════════════════════════════════════════════════════
     BGM 신디사이저 엔진 (브라이트 시티팝 아케이드 라운지 그루브)
     - 맑은 마림바·일렉트릭 건반 + 바운스 핑거 베이스 + 섬세한 브러시/림샷 포켓 리듬
     ═══════════════════════════════════════════════════════════════════ */
  let _currentTrack = 'lobby';
  let _baseInterval = 138; // 16분음표 약 108 BPM (경쾌하고 중독성 있는 라운지 템포)
  let _currentInterval = 138;
  let _bgmFilter = null;
  let _bgmDelayL = null;
  let _bgmDelayR = null;
  let _bgmWetGain = null;
  let _nextNoteTime = 0;

  function _midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  // 1. 로비 8마디(128스텝) 브라이트 시티 라운지 루프
  // (Gmaj9 -> A13 -> F#m11 -> Bm9 -> Em9 -> A13 -> Dmaj9 -> Am9/D13)
  const LOBBY_LEAD_MIDI = [
    // Bar 1: Gmaj9
    74, 0, 78, 0, 81, 0, 79, 78, 0, 74, 76, 78, 81, 0, 0, 0,
    // Bar 2: A13
    79, 0, 78, 0, 76, 0, 74, 76, 0, 71, 74, 76, 78, 0, 0, 0,
    // Bar 3: F#m11
    76, 0, 78, 0, 81, 0, 78, 0, 76, 0, 74, 0, 73, 0, 74, 0,
    // Bar 4: Bm9
    78, 0, 0, 76, 74, 0, 71, 0, 69, 0, 71, 74, 0, 76, 78, 0,
    // Bar 5: Em9
    79, 0, 0, 78, 76, 0, 74, 71, 67, 0, 69, 71, 74, 0, 76, 0,
    // Bar 6: A13
    78, 0, 79, 0, 81, 0, 83, 0, 81, 0, 78, 0, 76, 0, 74, 0,
    // Bar 7: Dmaj9
    78, 0, 0, 0, 0, 0, 76, 74, 76, 0, 78, 0, 81, 0, 78, 74,
    // Bar 8: Am9 -> D13
    76, 0, 0, 74, 72, 0, 0, 0, 74, 0, 76, 0, 78, 0, 0, 0
  ];

  // 8마디 바운스 핑거 베이스 (옥타브 & 5도 그루브)
  const LOBBY_BASS_MIDI = [
    43, 0, 0, 0, 0, 0, 50, 0, 43, 0, 0, 43, 47, 0, 50, 0, // G2
    45, 0, 0, 0, 0, 0, 52, 0, 45, 0, 0, 45, 49, 0, 52, 0, // A2
    42, 0, 0, 0, 0, 0, 49, 0, 42, 0, 0, 42, 45, 0, 49, 0, // F#2
    47, 0, 0, 0, 0, 0, 54, 0, 47, 0, 0, 47, 50, 0, 45, 0, // B2
    40, 0, 0, 0, 0, 0, 47, 0, 40, 0, 0, 40, 43, 0, 47, 0, // E2
    45, 0, 0, 0, 0, 0, 52, 0, 45, 0, 0, 45, 43, 0, 42, 0, // A2 -> walkdown
    38, 0, 0, 0, 0, 0, 45, 0, 38, 0, 0, 38, 42, 0, 45, 0, // D2
    45, 0, 0, 0, 0, 0, 52, 0, 50, 0, 0, 50, 45, 0, 42, 0  // Am9 -> D13
  ];

  // 글래시 로즈 4성 재즈-팝 코드 보이싱
  const LOBBY_CHORD_VOICINGS = [
    [59, 62, 66, 69], // Gmaj9
    [61, 64, 67, 71], // A13
    [57, 59, 61, 64], // F#m11
    [57, 61, 62, 66], // Bm9
    [59, 62, 66, 67], // Em9
    [61, 64, 66, 67], // A13
    [57, 61, 64, 66], // Dmaj9
    [60, 64, 66, 71]  // Am9 / D13
  ];

  // 2. 끝말잇기 전용 모던 플럭 4마디(64스텝) 트랙 (Am9 -> Fmaj7 -> Dm9 -> Em7)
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
    [60, 64, 67, 71], // Am9
    [57, 60, 64, 69], // Fmaj7
    [57, 60, 64, 69], // Dm9
    [59, 62, 66, 67]  // Em9
  ];

  // 노이즈 버퍼 캐시 (부드러운 브러시/셰이커 리듬용)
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

      // 모던한 공간감을 주는 소프트 스테레오 라운지 에코 (젖은 잔향으로 칩튠 건조함 해소)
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
    const cutoff = (track === 'wordchain') ? 2600 : 2450;
    _bgmFilter.frequency.setValueAtTime(cutoff, ctx.currentTime);
    _bgmMasterGain.gain.setTargetAtTime(_bgmVolume * 0.30, ctx.currentTime, 0.06);

    _nextNoteTime = ctx.currentTime + 0.04;
    _scheduleBgmAhead();
    _startBgmLoop();
  }

  function _startBgmLoop() {
    if (_bgmTimer) clearInterval(_bgmTimer);
    _bgmTimer = setInterval(_scheduleBgmAhead, 25);
  }

  // ── 시간에 비례한 실시간 BGM 가속 (끊김 없는 스텝 주기 변경) ──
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

      // ── 1. 웜 펠트/로즈 리드 건반 (소프트 어택 + 자연스러운 서스테인 페달 잔향) ──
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

        // 맑은 사인파 + 부드러운 트라이앵글 바디로 산뜻한 마림바/로즈 리드 톤 구현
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

        // 은은한 건반 타건 해머 벨(아주 작게)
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

      // ── 2. 따뜻한 로즈 화음 패드 (길게 깔리는 서스테인 + 부드러운 아르페지오 롤링) ──
      const triggerChord = (barStep === 0 || barStep === 8);
      if (triggerChord) {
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

      // ── 3. 부드러운 어쿠스틱/서브 핑거 베이스 ──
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

      // ── 4. 경쾌하고 산뜻한 어쿠스틱 림샷 & 셰이커 포켓 리듬 ──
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

      const isSnare = (barStep === 4 || barStep === 12);
      if (isSnare) {
        if (!isWordchain) {
          // 따뜻한 어쿠스틱 림 클릭(사이드스틱)으로 세련된 리듬감 부여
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
      _bgmMasterGain.gain.setTargetAtTime(_bgmMuted ? 0 : _bgmVolume * 0.30, _ctx.currentTime, 0.04);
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
    if (_bgmMuted) {
      stopBgm();
    } else {
      startBgm(_currentTrack);
    }
    return _bgmMuted;
  }

  function toggleSfxMute() {
    _sfxMuted = !_sfxMuted;
    localStorage.setItem('arcade_sfx_muted', _sfxMuted);
    return _sfxMuted;
  }

  /* ═══════════════════════════════════════════════════════════════════
     효과음 (SFX)
     ═══════════════════════════════════════════════════════════════════ */
  function playClick() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(800, now);
      osc.frequency.exponentialRampToValueAtTime(320, now + 0.04);

      gain.gain.setValueAtTime(0.12 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.045);
    } catch (_) {}
  }

  function playReady() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.09);

      gain.gain.setValueAtTime(0.18 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.11);
    } catch (_) {}
  }

  function playStart() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const notes = [523.25, 659.25, 783.99, 1046.50];
      notes.forEach((freq, idx) => {
        const start = ctx.currentTime + idx * 0.06;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.15 * _sfxVolume, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(start);
        osc.stop(start + 0.13);
      });
    } catch (_) {}
  }

  function playCountdown(num) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      const freq = num === 1 ? 880 : (num === 2 ? 660 : 440);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.15 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.095);
    } catch (_) {}
  }

  function playChat() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.06);

      gain.gain.setValueAtTime(0.1 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.075);
    } catch (_) {}
  }

  function playStone() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(80, now + 0.04);

      gain.gain.setValueAtTime(0.25 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.05);
    } catch (_) {}
  }

  function playApplePop() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(300, now);
      osc.frequency.exponentialRampToValueAtTime(950, now + 0.08);

      gain.gain.setValueAtTime(0.2 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.095);
    } catch (_) {}
  }

  function playTypeKey() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      const freq = 1200 + Math.random() * 300;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(400, now + 0.025);

      gain.gain.setValueAtTime(0.08 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.03);
    } catch (_) {}
  }

  function playWordSubmit() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.50];
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.07;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.2 * _sfxVolume, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(start);
        osc.stop(start + 0.18);
      });
    } catch (_) {}
  }

  function playBaskinPick() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(780, now + 0.06);

      gain.gain.setValueAtTime(0.18 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.07);
    } catch (_) {}
  }

  function playWin() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const notes = [523.25, 659.25, 783.99, 1046.50, 783.99, 1046.50];
      notes.forEach((freq, idx) => {
        const start = ctx.currentTime + idx * 0.08;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.2 * _sfxVolume, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.15);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(start);
        osc.stop(start + 0.17);
      });
    } catch (_) {}
  }

  function playLose() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const notes = [440, 415.30, 392, 349.23];
      notes.forEach((freq, idx) => {
        const start = ctx.currentTime + idx * 0.1;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.15 * _sfxVolume, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(start);
        osc.stop(start + 0.22);
      });
    } catch (_) {}
  }

  function playError() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      [150, 110].forEach((freq, idx) => {
        const start = now + idx * 0.08;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.18 * _sfxVolume, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(start);
        osc.stop(start + 0.13);
      });
    } catch (_) {}
  }

  /* ═══════════════════════════════════════════════════════════════════
     윷놀이 & 캐치마인드 전용 Web Audio 신디사이저 사운드
     ═══════════════════════════════════════════════════════════════════ */
  // 1. 윷 던지기 (나무 윷가락 4개가 부딪히며 공중에 튀어 착지하는 소리)
  function playYutThrow() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      // 4개의 윷가락이 짤깍거리며 바닥에 튀는 노이즈 + 목재 타격음
      [0, 0.04, 0.08, 0.13, 0.22].forEach((t, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = i % 2 === 0 ? 'triangle' : 'square';
        osc.frequency.setValueAtTime(320 + i * 90, now + t);
        osc.frequency.exponentialRampToValueAtTime(120, now + t + 0.05);

        gain.gain.setValueAtTime(0.22 * _sfxVolume, now + t);
        gain.gain.exponentialRampToValueAtTime(0.001, now + t + 0.05);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now + t);
        osc.stop(now + t + 0.06);
      });
    } catch (_) {}
  }

  // 2. 윷패 결과 발표음
  function playYutResult(key) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      if (key === 'yut' || key === 'mo') {
        // 🌟 윷/모 대박 팡파레! (경쾌한 상승 브라스 팡파레)
        const notes = [523.25, 659.25, 783.99, 1046.50, 1318.51];
        notes.forEach((freq, idx) => {
          const start = now + idx * 0.06;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, start);

          gain.gain.setValueAtTime(0.25 * _sfxVolume, start);
          gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);

          osc.connect(gain);
          gain.connect(ctx.destination);

          osc.start(start);
          osc.stop(start + 0.24);
        });
      } else if (key === 'backdo') {
        // 빽도 (익살스러운 하강 슬라이드)
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(220, now + 0.25);

        gain.gain.setValueAtTime(0.18 * _sfxVolume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now);
        osc.stop(now + 0.26);
      } else if (key === 'nak') {
        // 낙 (윷가락이 판 밖으로 나간 아쉬운 하강음)
        [392.0, 311.13, 233.08].forEach((freq, idx) => {
          const start = now + idx * 0.12;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, start);
          osc.frequency.exponentialRampToValueAtTime(freq * 0.88, start + 0.16);

          gain.gain.setValueAtTime(0.2 * _sfxVolume, start);
          gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);

          osc.connect(gain);
          gain.connect(ctx.destination);

          osc.start(start);
          osc.stop(start + 0.22);
        });
      } else {
        // 도 / 개 / 걸 (밝고 경쾌한 목탁/실로폰 차임)
        const stepsMap = { do: [523.25], gae: [523.25, 659.25], geol: [523.25, 659.25, 783.99] };
        const notes = stepsMap[key] || [523.25, 659.25];
        notes.forEach((freq, idx) => {
          const start = now + idx * 0.07;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, start);

          gain.gain.setValueAtTime(0.22 * _sfxVolume, start);
          gain.gain.exponentialRampToValueAtTime(0.001, start + 0.18);

          osc.connect(gain);
          gain.connect(ctx.destination);

          osc.start(start);
          osc.stop(start + 0.2);
        });
      }
    } catch (_) {}
  }

  // 3. 말 선택 (톡 터치음)
  function playPieceSelect() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(700, now);
      osc.frequency.exponentialRampToValueAtTime(950, now + 0.05);

      gain.gain.setValueAtTime(0.15 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.06);
    } catch (_) {}
  }

  // 4. 말 이동 및 착지 (윷판 위에 탁 놓이는 묵직한 착지음)
  function playPieceMove() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(450, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.08);

      gain.gain.setValueAtTime(0.24 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.09);
    } catch (_) {}
  }

  // 5. 상대 말 잡기 (호쾌한 타격음 + 승리 쾌감)
  function playPieceCatch() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      // 1) 묵직한 펀치 타격음
      const hitOsc = ctx.createOscillator();
      const hitGain = ctx.createGain();
      hitOsc.type = 'sawtooth';
      hitOsc.frequency.setValueAtTime(320, now);
      hitOsc.frequency.exponentialRampToValueAtTime(80, now + 0.12);

      hitGain.gain.setValueAtTime(0.3 * _sfxVolume, now);
      hitGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

      hitOsc.connect(hitGain);
      hitGain.connect(ctx.destination);
      hitOsc.start(now);
      hitOsc.stop(now + 0.13);

      // 2) 신나는 쾌감 챠임
      [659.25, 880, 1046.5].forEach((freq, idx) => {
        const start = now + 0.08 + idx * 0.06;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.22 * _sfxVolume, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.15);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.17);
      });
    } catch (_) {}
  }

  // 6. 말 업기 (파워업 상승 화음)
  function playPieceStack() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      [440, 554.37, 659.25, 880].forEach((freq, idx) => {
        const start = now + idx * 0.05;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.2 * _sfxVolume, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.16);
      });
    } catch (_) {}
  }

  // 7. 완주 골인 (환호 팡파레)
  function playPieceGoal() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.50, 1318.51, 1567.98];
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.07;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.25 * _sfxVolume, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.28);
      });
    } catch (_) {}
  }

  // 8. 딩동 (캐치마인드 제시어 알림)
  function playDing() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      [880, 1174.66].forEach((freq, idx) => {
        const start = now + idx * 0.1;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.22 * _sfxVolume, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.28);
      });
    } catch (_) {}
  }

  // 9. 째깍 (카운트다운)
  function playTick() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(880, now);

      gain.gain.setValueAtTime(0.12 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.05);
    } catch (_) {}
  }

  // 10. 주사위 순차 정렬 안착 톤 (도 레 미 파 솔 올라가는 영롱한 목탁/유리 톤)
  function playDiceAlign(step = 0) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const freqs = [440, 523.25, 587.33, 659.25, 783.99]; // A4, C5, D5, E5, G5
      const f = freqs[step % freqs.length] || 523.25;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 1.08, now + 0.08);

      gain.gain.setValueAtTime(0.18 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.13);
    } catch (_) {}
  }

  // 10-A. 3D 주사위 바구니 쉐이킹 달그락 소리 (목재 바구니 공명 + 주사위 충돌)
  let _lastDiceRattleAt = 0;
  function playDiceRattle(intensity = 0.65) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const nowMs = Date.now();
    if (nowMs - _lastDiceRattleAt < 58) return;
    _lastDiceRattleAt = nowMs;

    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const clamped = Math.max(0.2, Math.min(1.0, intensity));
      const tapCount = clamped > 0.6 ? 3 : 2;
      for (let i = 0; i < tapCount; i++) {
        const t = now + i * (0.022 + Math.random() * 0.016);
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const baseFreq = 320 + Math.random() * 260;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(baseFreq * 1.45, t);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.72, t + 0.036);

        gain.gain.setValueAtTime(0.11 * clamped * _sfxVolume, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.042);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.046);

        const clickOsc = ctx.createOscillator();
        const clickGain = ctx.createGain();
        clickOsc.type = 'sine';
        clickOsc.frequency.setValueAtTime(1650 + Math.random() * 950, t);
        clickOsc.frequency.exponentialRampToValueAtTime(820, t + 0.016);
        clickGain.gain.setValueAtTime(0.075 * clamped * _sfxVolume, t);
        clickGain.gain.exponentialRampToValueAtTime(0.001, t + 0.02);
        clickOsc.connect(clickGain);
        clickGain.connect(ctx.destination);
        clickOsc.start(t);
        clickOsc.stop(t + 0.022);
      }
    } catch (_) {}
  }

  // 10-B. 바구니가 빠지며 주사위가 쏟아지는 휙+와르르 연출음
  function playDicePour() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const len = Math.floor(ctx.sampleRate * 0.22);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const env = Math.sin((i / len) * Math.PI);
        data[i] = (Math.random() * 2 - 1) * env * 0.45;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(520, now);
      filter.frequency.exponentialRampToValueAtTime(1400, now + 0.14);
      filter.Q.value = 1.6;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.18 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(now);
      noise.stop(now + 0.23);
    } catch (_) {}
  }

  // 10-C. 3D 주사위 바닥(펠트) / 원목 벽 / 주사위 간 물리 충돌음
  let _lastDiceHitAt = 0;
  function playDiceHit(velocity = 0.6, surface = 'felt') {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const nowMs = Date.now();
    if (nowMs - _lastDiceHitAt < 26) return;
    _lastDiceHitAt = nowMs;

    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const v = Math.max(0.12, Math.min(1.0, velocity));
      const jitter = 0.9 + Math.random() * 0.22;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      if (surface === 'dice') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(2400 * jitter, now);
        osc.frequency.exponentialRampToValueAtTime(1180 * jitter, now + 0.025);
        gain.gain.setValueAtTime(0.14 * v * _sfxVolume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
      } else if (surface === 'wood') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(860 * jitter, now);
        osc.frequency.exponentialRampToValueAtTime(340 * jitter, now + 0.048);
        gain.gain.setValueAtTime(0.18 * v * _sfxVolume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      } else {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(420 * jitter, now);
        osc.frequency.exponentialRampToValueAtTime(135 * jitter, now + 0.055);
        gain.gain.setValueAtTime(0.2 * v * _sfxVolume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.064);

        const tap = ctx.createOscillator();
        const tapGain = ctx.createGain();
        tap.type = 'sine';
        tap.frequency.setValueAtTime(1350 * jitter, now);
        tap.frequency.exponentialRampToValueAtTime(620, now + 0.018);
        tapGain.gain.setValueAtTime(0.09 * v * _sfxVolume, now);
        tapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.024);
        tap.connect(tapGain);
        tapGain.connect(ctx.destination);
        tap.start(now);
        tap.stop(now + 0.028);
      }
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.07);
    } catch (_) {}
  }

  // 11. 야추 족보(4 of a Kind, 풀하우스, 스트레이트, 야추) 달성 시 알림 팡파르
  function playComboAnnouncement(isYacht = false) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const notes = isYacht ? [523.25, 659.25, 783.99, 1046.50] : [440, 554.37, 659.25, 880];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = isYacht ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.07);

        gain.gain.setValueAtTime(0.22 * _sfxVolume, now + i * 0.07);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.32);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.07);
        osc.stop(now + i * 0.07 + 0.34);
      });
    } catch (_) {}
  }

  // 12. 알까기 장기알 튕기기 (Flick) 효과음
  function playAlkkagiFlick(powerRatio = 0.5) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const p = Math.max(0.1, Math.min(1.0, powerRatio));
      
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220 + p * 350, now);
      osc.frequency.exponentialRampToValueAtTime(80, now + 0.08);

      gain.gain.setValueAtTime(0.3 * p * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
    } catch (_) {}
  }

  // 13. 알까기 장기알 충돌 (Hit/Clack) 효과음 - 묵직하고 맑은 나무알 부딪힘
  function playAlkkagiHit(impactSpeed = 1.0) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const spd = Math.max(0.15, Math.min(2.0, impactSpeed));
      
      // 고주파 타격음 (딱!)
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(680 + Math.random() * 80, now);
      osc1.frequency.exponentialRampToValueAtTime(160, now + 0.045);

      gain1.gain.setValueAtTime(0.35 * Math.min(1.0, spd) * _sfxVolume, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.055);

      // 저주파 원목 울림 (탁!)
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(260 + Math.random() * 40, now);
      osc2.frequency.exponentialRampToValueAtTime(90, now + 0.06);

      gain2.gain.setValueAtTime(0.28 * Math.min(1.0, spd) * _sfxVolume, now);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now);
      osc2.stop(now + 0.07);
    } catch (_) {}
  }

  // 14. 알까기 장기알 낙하 (Fall / Drop out) 효과음 - 호루라기/휘익 퐁!
  function playAlkkagiFall() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(650, now);
      osc.frequency.exponentialRampToValueAtTime(120, now + 0.28);

      gain.gain.setValueAtTime(0.32 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.32);
    } catch (_) {}
  }

  // 15. 알까기 기물 선택 (Select / Drag touch) 효과음 - 묵직하고 둔탁한 목각 터치음 (툭!)
  function playAlkkagiSelect() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(50, now + 0.05);

      gain.gain.setValueAtTime(0.32 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.06);
    } catch (_) {}
  }

  // 16. 화투 카드 딜 (Deal / Card Slide) - 슉! 바람을 가르는 부드러운 패 돌리기 소리
  function playHwatuDeal() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      // 노이즈 버퍼 기반 카드 슬라이드 슉!
      const bufferSize = ctx.sampleRate * 0.08;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2400, now);
      filter.frequency.exponentialRampToValueAtTime(800, now + 0.08);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.28 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(now);
    } catch (_) {}
  }

  // 17. 화투 패 바닥 스냅 (Snap / Flip / Slap) - 찰싹! 딱! 화투 특유의 맛깔나는 원목/모포 타격음
  function playHwatuSnap() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      // 날카로운 딱! (고주파 트라이앵글)
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(1400, now);
      osc1.frequency.exponentialRampToValueAtTime(180, now + 0.05);

      gain1.gain.setValueAtTime(0.45 * _sfxVolume, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.06);

      // 묵직한 모포 쿠션감 (사인파 펀치)
      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(280, now);
      osc2.frequency.exponentialRampToValueAtTime(60, now + 0.08);

      gain2.gain.setValueAtTime(0.35 * _sfxVolume, now);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now);
      osc2.stop(now + 0.09);
    } catch (_) {}
  }

  // 18. 칩 베팅 / 판돈 투입 (Chip Bet) - 짤랑짤랑 경쾌하고 맑은 세라믹 칩 사운드
  function playChipBet() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const pitches = [2400, 3200, 4100];
      pitches.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const start = now + idx * 0.025;
        osc.frequency.setValueAtTime(freq, start);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.7, start + 0.08);

        gain.gain.setValueAtTime(0.22 * _sfxVolume, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.09);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.1);
      });
    } catch (_) {}
  }

  // 19. 다이 (Fold) - 아쉬운 하향 톤
  function playSeotdaFold() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(380, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.25);

      gain.gain.setValueAtTime(0.25 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    } catch (_) {}
  }

  // 20. 땡 달성 (Ddaeng! 1땡~장땡) - 웅장하고 힘찬 팡파레
  function playSeotdaDdaeng() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const chords = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6
      chords.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        const start = now + idx * 0.06;
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.3 * _sfxVolume, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.48);
      });
    } catch (_) {}
  }

  // 21. 광땡 달성 (Gwang Ddaeng! 38광땡/13광땡/18광땡) - 눈부신 초특급 브라스 팡파레 & 아르페지오
  function playSeotdaGwang() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.50, 1318.51, 1567.98]; // C5, E5, G5, C6, E6, G6
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        const start = now + idx * 0.05;
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.24 * _sfxVolume, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.6);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.65);
      });
    } catch (_) {}
  }

  // 22. 구사 재경기 / 나가리 (Rematch / Nagari) - 팽팽한 반전 긴장감 사운드
  function playSeotdaRematch() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.setValueAtTime(466.16, now + 0.12);
      osc.frequency.setValueAtTime(523.25, now + 0.24);

      gain.gain.setValueAtTime(0.25 * _sfxVolume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.5);
    } catch (_) {}
  }

  // 23. 감정표현 이모지 4종 전용 은은한 효과음 (웃기 / 화남 / 놀람 / 축하 - 튀지 않는 약한 볼륨)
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
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(kind === 'angry' ? 680 : 2100, now);
      lp.connect(ctx.destination);

      if (kind === 'laugh' || kind === '😂') {
        // 웃기: 가볍고 경쾌한 3연음 버블 웃음음 ("까르르")
        const notes = [784, 880, 1046.5];
        notes.forEach((f, idx) => {
          const t = now + idx * 0.055;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f * 0.94, t);
          osc.frequency.exponentialRampToValueAtTime(f, t + 0.035);

          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(0.065 * _sfxVolume, t + 0.008);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);

          osc.connect(gain);
          gain.connect(lp);
          osc.start(t);
          osc.stop(t + 0.085);
        });
      } else if (kind === 'angry' || kind === '😡') {
        // 화남: 거칠지 않고 귀엽게 투덜대는 낮은 2음 ("흥!")
        [
          { f1: 215, f2: 145, offset: 0, dur: 0.095 },
          { f1: 175, f2: 118, offset: 0.085, dur: 0.115 }
        ].forEach(seg => {
          const t = now + seg.offset;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(seg.f1, t);
          osc.frequency.exponentialRampToValueAtTime(seg.f2, t + seg.dur);

          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(0.085 * _sfxVolume, t + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + seg.dur);

          osc.connect(gain);
          gain.connect(lp);
          osc.start(t);
          osc.stop(t + seg.dur + 0.02);
        });
      } else if (kind === 'surprise' || kind === '😮') {
        // 놀람: 말풍선처럼 둥글게 퐁 올라가는 음 ("앗!")
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(380, now);
        osc.frequency.exponentialRampToValueAtTime(740, now + 0.075);
        osc.frequency.exponentialRampToValueAtTime(660, now + 0.145);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.08 * _sfxVolume, now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

        osc.connect(gain);
        gain.connect(lp);
        osc.start(now);
        osc.stop(now + 0.17);
      } else if (kind === 'celebrate' || kind === '🎉') {
        // 축하: 은은하게 반짝이는 미니 3화음 차임 ("짜잔~")
        const notes = [659.25, 783.99, 1046.5];
        notes.forEach((f, idx) => {
          const t = now + idx * 0.048;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, t);

          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.linearRampToValueAtTime(0.06 * _sfxVolume, t + 0.01);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);

          osc.connect(gain);
          gain.connect(lp);
          osc.start(t);
          osc.stop(t + 0.22);
        });
      }
    } catch (_) {}
  }

  /* ═══════════════════════════════════════════════════════════════════
     타일 러미 전용 아크릴/세라믹 타일 물리 효과음 엔진
     - 잡기(Pickup), 묶음 들기(Group), 칸 이동(Slide), 내려놓기(Drop),
       정렬 셔플(Sort), 뽑기(Draw), 원복(Reset), 완료(Commit), 거부(Invalid)
     ═══════════════════════════════════════════════════════════════════ */
  let _lastTileSlideTs = 0;

  function _playCeramicKnock(ctx, t, pitchScale = 1.0, volScale = 1.0) {
    const jitter = 0.96 + Math.random() * 0.08;
    const fBase = 1040 * pitchScale * jitter;

    // 1. 세라믹/아크릴 바디 노크 (짧은 공명)
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(fBase, t);
    bodyOsc.frequency.exponentialRampToValueAtTime(fBase * 0.44, t + 0.032);

    bodyGain.gain.setValueAtTime(0.0001, t);
    bodyGain.gain.linearRampToValueAtTime(0.20 * volScale * _sfxVolume, t + 0.0025);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.038);

    bodyOsc.connect(bodyGain);
    bodyGain.connect(ctx.destination);
    bodyOsc.start(t);
    bodyOsc.stop(t + 0.044);

    // 2. 고주파 딱! 부딪힘 어택 (필터링 노이즈)
    const noise = _getNoiseBuffer(ctx);
    if (noise) {
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = noise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2550 * pitchScale * jitter, t);
      bp.Q.setValueAtTime(2.2, t);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, t);
      nGain.gain.linearRampToValueAtTime(0.24 * volScale * _sfxVolume, t + 0.002);
      nGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);

      nSrc.connect(bp);
      bp.connect(nGain);
      nGain.connect(ctx.destination);
      nSrc.start(t);
      nSrc.stop(t + 0.024);
    }
  }

  function playTilePickup(isRemote = false) {
    if (_sfxMuted) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const vol = isRemote ? 0.34 : 0.72;
      _playCeramicKnock(ctx, now, 1.24, vol);
    } catch (_) {}
  }

  function playTileGroupPickup(isRemote = false) {
    if (_sfxMuted) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const scale = isRemote ? 0.55 : 1.0;
      _playCeramicKnock(ctx, now, 1.05, 0.72 * scale);
      _playCeramicKnock(ctx, now + 0.042, 1.36, 0.85 * scale);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now + 0.03);
      osc.frequency.exponentialRampToValueAtTime(990, now + 0.11);
      g.gain.setValueAtTime(0.0001, now + 0.03);
      g.gain.linearRampToValueAtTime(0.075 * scale * _sfxVolume, now + 0.045);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + 0.03);
      osc.stop(now + 0.14);
    } catch (_) {}
  }

  function playTileSlide(isRemote = false) {
    if (_sfxMuted) return;
    const ts = Date.now();
    if (ts - _lastTileSlideTs < 60) return;
    _lastTileSlideTs = ts;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      _playCeramicKnock(ctx, ctx.currentTime, 1.52, isRemote ? 0.14 : 0.28);
    } catch (_) {}
  }

  function playTileDrop(count = 1, isRemote = false) {
    if (_sfxMuted) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const baseVol = isRemote ? 0.45 : 0.96;
      const clicks = Math.max(1, Math.min(4, count));
      for (let i = 0; i < clicks; i++) {
        _playCeramicKnock(ctx, now + i * 0.026, 0.92 + i * 0.07, baseVol * (i === 0 ? 1 : 0.72));
      }
    } catch (_) {}
  }

  function playTileSort() {
    if (_sfxMuted) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      for (let i = 0; i < 6; i++) {
        _playCeramicKnock(ctx, now + i * 0.032, 0.88 + i * 0.11, 0.62);
      }
    } catch (_) {}
  }

  function playTileDraw() {
    if (_sfxMuted) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      _playCeramicKnock(ctx, now, 0.82, 0.55);
      _playCeramicKnock(ctx, now + 0.065, 1.12, 0.85);
    } catch (_) {}
  }

  function playTileReset() {
    if (_sfxMuted) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      for (let i = 0; i < 3; i++) {
        _playCeramicKnock(ctx, now + i * 0.038, 1.25 - i * 0.14, 0.68);
      }
    } catch (_) {}
  }

  function playTileInvalid() {
    if (_sfxMuted) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(125, now + 0.11);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.18 * _sfxVolume, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.14);
    } catch (_) {}
  }

  function playTileCommit(isFirstMeld = false) {
    if (_sfxMuted) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      _playCeramicKnock(ctx, now, 1.05, 0.9);
      const notes = isFirstMeld ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];
      notes.forEach((f, idx) => {
        const t = now + 0.02 + idx * 0.045;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.095 * _sfxVolume, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.24);
      });
    } catch (_) {}
  }

  function playTurnNotify() {
    if (_sfxMuted) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [783.99, 987.77].forEach((f, idx) => { // G5 -> B5 산뜻한 내 턴 알림 차임
        const t = now + idx * 0.07;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.11 * _sfxVolume, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.24);
      });
    } catch (_) {}
  }

  // 제한시간 임박 경고음 (10초 진입 더블 경고 + 5~1초 카운트다운 틱)
  function playTimerUrgent(sec = 10) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      if (sec >= 6) {
        [987.77, 783.99].forEach((f, idx) => {
          const t = now + idx * 0.085;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, t);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.16 * _sfxVolume, t + 0.01);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
          osc.connect(g);
          g.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.16);
        });
      } else {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        const f = sec <= 3 ? 1174.66 : 987.77;
        osc.frequency.setValueAtTime(f, now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime((sec <= 3 ? 0.15 : 0.11) * _sfxVolume, now + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.095);
      }
    } catch (_) {}
  }

  function playPop() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(860, now + 0.048);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.14 * _sfxVolume, now + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.062);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.07);
    } catch (_) {}
  }

  function playWater() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(940, now + 0.055);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.12);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.15 * _sfxVolume, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.14);
    } catch (_) {}
  }

  function playTrash() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const noise = _getNoiseBuffer(ctx);
      if (noise) {
        const nSrc = ctx.createBufferSource();
        nSrc.buffer = noise;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1600, now);
        bp.frequency.exponentialRampToValueAtTime(520, now + 0.09);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.16 * _sfxVolume, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
        nSrc.connect(bp);
        bp.connect(g);
        g.connect(ctx.destination);
        nSrc.start(now);
        nSrc.stop(now + 0.11);
      }
    } catch (_) {}
  }

  function playBomb() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(135, now);
      osc.frequency.exponentialRampToValueAtTime(36, now + 0.28);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(520, now);
      g.gain.setValueAtTime(0.28 * _sfxVolume, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.30);
      osc.connect(lp);
      lp.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.32);
    } catch (_) {}
  }

  // 컬러원(UNO) 전용 카드 효과음 합성 헬퍼 & SFX 세트
  function _cardTone(ctx, t, freq, endFreq, dur, vol, type = 'triangle') {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + dur * 0.85);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.012, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.015);
  }

  function _cardNoiseSnap(ctx, t, freqStart, freqEnd, dur, vol) {
    const noise = _getNoiseBuffer(ctx);
    if (!noise) return;
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freqStart, t);
    bp.frequency.exponentialRampToValueAtTime(Math.max(120, freqEnd), t + dur);
    bp.Q.value = 1.4;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(vol, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    nSrc.connect(bp);
    bp.connect(ng);
    ng.connect(ctx.destination);
    nSrc.start(t);
    nSrc.stop(t + dur + 0.01);
  }

  function playCardPlay(value = '', isRemote = false) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const gainScale = (isRemote ? 0.72 : 1.0) * _sfxVolume;

      // 1) 종이 카드 착지 스냅
      _cardNoiseSnap(ctx, now, isRemote ? 1800 : 2400, 740, 0.068, 0.16 * gainScale);

      // 2) 카드 성격별 톤 악센트
      if (value === 'wild4') {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
          _cardTone(ctx, now + idx * 0.036, f, f * 1.03, 0.16, 0.13 * gainScale, 'triangle');
        });
        _cardTone(ctx, now + 0.04, 155.56, 110, 0.18, 0.14 * gainScale, 'sine');
      } else if (value === 'wild') {
        [523.25, 698.46, 880, 1174.66].forEach((f, idx) => {
          _cardTone(ctx, now + idx * 0.032, f, 0, 0.13, 0.11 * gainScale, 'sine');
        });
      } else if (value === 'draw2') {
        _cardNoiseSnap(ctx, now + 0.06, 2600, 1100, 0.05, 0.11 * gainScale);
        [440, 311.13].forEach((f, idx) => {
          _cardTone(ctx, now + idx * 0.055, f, f * 0.92, 0.12, 0.14 * gainScale, 'triangle');
        });
      } else if (value === 'reverse') {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(460, now);
        osc.frequency.exponentialRampToValueAtTime(820, now + 0.06);
        osc.frequency.exponentialRampToValueAtTime(440, now + 0.13);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.14 * gainScale, now + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.15);
      } else if (value === 'skip') {
        _cardTone(ctx, now, 680, 220, 0.095, 0.15 * gainScale, 'triangle');
        _cardTone(ctx, now + 0.045, 320, 180, 0.075, 0.10 * gainScale, 'square');
      } else {
        const pitchShift = (typeof value === 'number' && value >= 0 && value <= 9) ? (440 + value * 24) : 500;
        _cardTone(ctx, now, pitchShift, pitchShift * 0.72, 0.068, 0.11 * gainScale, 'sine');
      }
    } catch (_) {}
  }

  function playCardDeal() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      for (let i = 0; i < 6; i++) {
        const t = now + i * 0.048;
        _cardNoiseSnap(ctx, t, 2200 + i * 110, 950, 0.045, 0.11 * _sfxVolume);
        _cardTone(ctx, t, 520 + i * 45, 620 + i * 50, 0.04, 0.055 * _sfxVolume, 'sine');
      }
    } catch (_) {}
  }

  function playCardDraw(count = 1) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const n = Math.max(1, Math.min(6, count));
      for (let i = 0; i < n; i++) {
        const t = now + i * 0.075;
        _cardNoiseSnap(ctx, t, 1900, 2900, 0.06, 0.13 * _sfxVolume);
        _cardTone(ctx, t + 0.015, 360 + i * 35, 580 + i * 40, 0.075, 0.095 * _sfxVolume, 'triangle');
      }
    } catch (_) {}
  }

  function playCardPenalty(count = 2) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const n = Math.max(2, Math.min(4, count));
      for (let i = 0; i < n; i++) {
        const t = now + i * 0.068;
        _cardNoiseSnap(ctx, t, 2400, 1200, 0.052, 0.14 * _sfxVolume);
        _cardTone(ctx, t, 380 - i * 28, 220 - i * 18, 0.085, 0.13 * _sfxVolume, 'triangle');
      }
    } catch (_) {}
  }

  function playCardSort() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99].forEach((f, i) => {
        const t = now + i * 0.032;
        _cardNoiseSnap(ctx, t, 2500, 1600, 0.035, 0.08 * _sfxVolume);
        _cardTone(ctx, t, f, f * 1.08, 0.065, 0.075 * _sfxVolume, 'sine');
      });
    } catch (_) {}
  }

  function playCardSelect() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      _cardNoiseSnap(ctx, now, 2800, 1600, 0.025, 0.065 * _sfxVolume);
      _cardTone(ctx, now, 760, 920, 0.038, 0.055 * _sfxVolume, 'sine');
    } catch (_) {}
  }

  function playCardPass() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      _cardTone(ctx, now, 520, 390, 0.08, 0.095 * _sfxVolume, 'sine');
      _cardTone(ctx, now + 0.045, 390, 293.66, 0.085, 0.085 * _sfxVolume, 'sine');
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
      _cardTone(ctx, now, f, f * 1.25, 0.09, 0.12 * _sfxVolume, 'sine');
      _cardTone(ctx, now + 0.045, f * 1.25, f * 1.5, 0.11, 0.10 * _sfxVolume, 'triangle');
    } catch (_) {}
  }

  function playUnoDanger() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [0, 0.11].forEach((offset) => {
        _cardTone(ctx, now + offset, 880, 740, 0.085, 0.11 * _sfxVolume, 'triangle');
      });
    } catch (_) {}
  }

  function playUnoCatch() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [659.25, 987.77, 1318.51].forEach((f, i) => {
        _cardTone(ctx, now + i * 0.045, f, f * 1.05, 0.14, 0.14 * _sfxVolume, i === 2 ? 'triangle' : 'sine');
      });
    } catch (_) {}
  }

  function playUnoShout() {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [587.33, 880, 1174.66, 1567.98].forEach((f, idx) => {
        const t = now + idx * 0.042;
        _cardTone(ctx, t, f, 0, 0.22, (idx >= 2 ? 0.17 : 0.13) * _sfxVolume, idx >= 2 ? 'triangle' : 'sine');
      });
    } catch (_) {}
  }

  function playStackBuild(stackCount = 2) {
    if (_sfxMuted || _sfxVolume <= 0) return;
    const ctx = _getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const tier = Math.min(8, Math.max(1, Math.floor(stackCount / 2)));
      const base = 420 + tier * 55;
      _cardTone(ctx, now, base, base * 1.35, 0.11, 0.14 * _sfxVolume, 'triangle');
      _cardTone(ctx, now + 0.055, base * 1.35, base * 1.68, 0.13, 0.13 * _sfxVolume, 'sine');
    } catch (_) {}
  }

  function playWinSound() {
    playWin();
  }

  return {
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
