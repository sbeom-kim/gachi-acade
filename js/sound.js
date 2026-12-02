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

  /* ═══════════════════════════════════════════════════════════════════
     BGM 신디사이저 엔진 (Lookahead 스케줄러 + 워밍 필터 + 스윙 8마디 그루브)
     ═══════════════════════════════════════════════════════════════════ */
  let _currentTrack = 'lobby';
  let _baseInterval = 136; // 16분음표 약 110 BPM
  let _currentInterval = 136;
  let _bgmFilter = null;
  let _nextNoteTime = 0;

  function _midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  // 1. 로비 8마디(128스텝) 코지 아케이드 시티팝 루프 (Fmaj7 -> G6 -> Em7 -> Am7 -> Dm9 -> G13 -> Cmaj7 -> Gm7/C9)
  // '.'(0)은 쉼표, 양수는 MIDI 음정 (중독성 있는 A/B 콜앤리스폰스 멜로디)
  const LOBBY_LEAD_MIDI = [
    // Bar 1: Fmaj7 (E5 . G5 A5 . . G5 . E5 . D5 C5 . D5 E5 .)
    76, 0, 79, 81, 0, 0, 79, 0, 76, 0, 74, 72, 0, 74, 76, 0,
    // Bar 2: G6 (D5 . E5 G5 . . E5 . D5 . B4 . G4 A4 B4 .)
    74, 0, 76, 79, 0, 0, 76, 0, 74, 0, 71, 0, 67, 69, 71, 0,
    // Bar 3: Em7 (G5 . E5 D5 . C5 . B4 . D5 E5 . G5 . A5 .)
    79, 0, 76, 74, 0, 72, 0, 71, 0, 74, 76, 0, 79, 0, 81, 0,
    // Bar 4: Am7 (E5 . C5 A4 . . . G4 A4 . C5 . E5 . G5 .)
    76, 0, 72, 69, 0, 0, 0, 67, 69, 0, 72, 0, 76, 0, 79, 0,
    // Bar 5: Dm9 (F5 . E5 D5 . . C5 D5 . E5 . F5 . A5 G5 .)
    77, 0, 76, 74, 0, 0, 72, 74, 0, 76, 0, 77, 0, 81, 79, 0,
    // Bar 6: G13 (E5 . D5 B4 . . A4 B4 . D5 . G5 . E5 D5 .)
    76, 0, 74, 71, 0, 0, 69, 71, 0, 74, 0, 79, 0, 76, 74, 0,
    // Bar 7: Cmaj7 (C5 . D5 E5 . . G5 . E5 . D5 C5 . . G4 A4)
    72, 0, 74, 76, 0, 0, 79, 0, 76, 0, 74, 72, 0, 0, 67, 69,
    // Bar 8: Gm7 -> C9 turnaround (Bb4 . C5 D5 . . C5 Bb4 . A4 . G4 . E4 . G4)
    70, 0, 72, 74, 0, 0, 72, 70, 0, 69, 0, 67, 0, 64, 0, 67
  ];

  // 8마디 바운스 베이스 (싱코페이션 + 마디 전환 패싱 노트)
  const LOBBY_BASS_MIDI = [
    41, 0, 0, 41, 0, 0, 53, 0, 41, 0, 45, 0, 48, 0, 52, 0, // F2 -> C3
    43, 0, 0, 43, 0, 0, 55, 0, 43, 0, 47, 0, 50, 0, 43, 0, // G2
    40, 0, 0, 40, 0, 0, 52, 0, 40, 0, 43, 0, 47, 0, 50, 0, // E2
    45, 0, 0, 45, 0, 0, 57, 0, 45, 0, 52, 0, 48, 0, 45, 43, // A2 -> G2 pickup
    38, 0, 0, 38, 0, 0, 50, 0, 38, 0, 41, 0, 45, 0, 48, 0, // D2
    43, 0, 0, 43, 0, 0, 55, 0, 43, 0, 47, 0, 50, 0, 41, 0, // G2
    48, 0, 0, 48, 0, 0, 60, 0, 48, 0, 47, 0, 45, 0, 43, 0, // C3 walkdown
    43, 0, 0, 43, 0, 0, 48, 0, 48, 0, 0, 48, 0, 43, 45, 47 // Gm7 -> C9 turnaround
  ];

  // 따뜻한 로즈 일렉트릭 피아노 3화음/7화음 패드 (매 마디 1박 & &of2 스트로크)
  const LOBBY_CHORD_VOICINGS = [
    [60, 64, 69], // Fmaj7 (C4, E4, A4)
    [62, 64, 71], // G6    (D4, E4, B4)
    [59, 62, 67], // Em7   (B3, D4, G4)
    [60, 64, 67], // Am7   (C4, E4, G4)
    [60, 64, 69], // Dm9   (C4, E4, A4)
    [59, 64, 65], // G13   (B3, E4, F4)
    [59, 64, 67], // Cmaj7 (B3, E4, G4)
    [58, 62, 67]  // Gm7/C9 (Bb3, D4, G4)
  ];

  // 2. 끝말잇기 전용 스피디 4마디(64스텝) 아케이드 배틀 트랙 (Am -> F -> Dm -> E7)
  const WORDCHAIN_LEAD_MIDI = [
    69, 0, 72, 76, 0, 72, 76, 81, 79, 0, 76, 72, 69, 72, 76, 0,
    65, 0, 69, 72, 0, 69, 72, 77, 76, 0, 72, 69, 65, 69, 72, 0,
    62, 0, 65, 69, 0, 65, 69, 74, 72, 0, 69, 65, 62, 65, 69, 0,
    64, 0, 68, 71, 0, 74, 71, 76, 79, 0, 76, 74, 71, 68, 64, 0
  ];
  const WORDCHAIN_BASS_MIDI = [
    45, 57, 45, 57, 45, 57, 45, 57, 45, 57, 45, 57, 45, 55, 57, 52,
    41, 53, 41, 53, 41, 53, 41, 53, 41, 53, 41, 53, 41, 48, 53, 45,
    38, 50, 38, 50, 38, 50, 38, 50, 38, 50, 38, 50, 38, 45, 50, 41,
    40, 52, 40, 52, 40, 52, 40, 52, 40, 52, 40, 52, 40, 47, 52, 43
  ];
  const WORDCHAIN_CHORD_VOICINGS = [
    [60, 64, 69], // Am
    [57, 60, 65], // F
    [57, 62, 65], // Dm
    [56, 62, 64]  // E7
  ];

  // 노이즈 버퍼 캐시 (부드러운 셰이커/스네어 브러시 리듬용)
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
      _bgmFilter.frequency.setValueAtTime(2900, ctx.currentTime);
      _bgmFilter.Q.setValueAtTime(0.6, ctx.currentTime);
    }
    if (!_bgmMasterGain) {
      _bgmMasterGain = ctx.createGain();
      _bgmFilter.connect(_bgmMasterGain);
      _bgmMasterGain.connect(ctx.destination);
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

    _baseInterval = (track === 'wordchain') ? 120 : 136;
    _currentInterval = _baseInterval;

    _ensureBgmBus(ctx);
    const cutoff = (track === 'wordchain') ? 4000 : 2850;
    _bgmFilter.frequency.setValueAtTime(cutoff, ctx.currentTime);
    _bgmMasterGain.gain.setTargetAtTime(_bgmVolume * 0.28, ctx.currentTime, 0.04);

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
    const targetInterval = Math.round(74 + clamped * (120 - 74));
    if (Math.abs(_currentInterval - targetInterval) >= 3) {
      _currentInterval = targetInterval;
    }
  }

  function _scheduleBgmAhead() {
    if (!_bgmPlaying || _bgmMuted) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const ctx = _getCtx();
    if (!ctx) return;

    // 탭 백그라운드 전환 등으로 시간이 크게 밀렸을 때 폭주 방지
    if (_nextNoteTime < ctx.currentTime - 0.2) {
      _nextNoteTime = ctx.currentTime + 0.03;
    }

    const lookaheadSec = 0.12;
    while (_nextNoteTime < ctx.currentTime + lookaheadSec) {
      const stepDur = _currentInterval / 1000;
      const isOdd = (_bgmStep % 2 === 1);
      const swingOffset = (_currentTrack === 'lobby' && isOdd) ? (stepDur * 0.08) : 0;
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

      // ── 1. 리드 멜로디 (클릭리스 ADSR 벨 마림바 / 신스 플럭) ──
      const leadMidi = leadArr[idx];
      if (leadMidi > 0) {
        const freq = _midiToFreq(leadMidi);
        const isHeld = (idx + 1 < leadArr.length && leadArr[idx + 1] === 0);
        const dur = isHeld ? (stepDur * 1.95) : (stepDur * 1.15);

        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const g1 = ctx.createGain();
        const g2 = ctx.createGain();

        osc1.type = isWordchain ? 'sawtooth' : 'triangle';
        osc1.frequency.setValueAtTime(freq, t);

        // 은은한 배음(옥타브 위 사인)으로 맑은 마림바/벨 질감 부여
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(freq * 2, t);

        const peak1 = isWordchain ? 0.14 : 0.24;
        const peak2 = isWordchain ? 0.04 : 0.07;

        g1.gain.setValueAtTime(0.0001, t);
        g1.gain.linearRampToValueAtTime(peak1, t + 0.01);
        g1.gain.exponentialRampToValueAtTime(0.0001, t + dur);

        g2.gain.setValueAtTime(0.0001, t);
        g2.gain.linearRampToValueAtTime(peak2, t + 0.006);
        g2.gain.exponentialRampToValueAtTime(0.0001, t + Math.min(dur, 0.14));

        osc1.connect(g1);
        osc2.connect(g2);
        g1.connect(_bgmFilter);
        g2.connect(_bgmFilter);

        osc1.start(t);
        osc2.start(t);
        osc1.stop(t + dur + 0.02);
        osc2.stop(t + Math.min(dur, 0.14) + 0.02);
      }

      // ── 2. 따뜻한 로즈 화음 패드 (1박 & &of2 그루브 스트로크) ──
      const triggerChord = isWordchain ? (barStep === 0 || barStep === 8) : (barStep === 0 || barStep === 6);
      if (triggerChord) {
        const voicing = chordArr[barIdx];
        const chordDur = (barStep === 0) ? (stepDur * 5.6) : (stepDur * 7.5);
        voicing.forEach((m, vIdx) => {
          const cOsc = ctx.createOscillator();
          const cGain = ctx.createGain();
          cOsc.type = 'sine';
          cOsc.frequency.setValueAtTime(_midiToFreq(m), t);

          const peak = isWordchain ? 0.055 : 0.065;
          const onset = t + vIdx * 0.006; // 미세 스트럼 효과로 자연스러운 건반 터치
          cGain.gain.setValueAtTime(0.0001, onset);
          cGain.gain.linearRampToValueAtTime(peak, onset + 0.018);
          cGain.gain.exponentialRampToValueAtTime(0.0001, onset + chordDur);

          cOsc.connect(cGain);
          cGain.connect(_bgmFilter);
          cOsc.start(onset);
          cOsc.stop(onset + chordDur + 0.02);
        });
      }

      // ── 3. 그루비한 바운스 베이스 (클릭 없는 묵직한 저음) ──
      const bassMidi = bassArr[step % bassArr.length];
      if (bassMidi > 0) {
        const bFreq = _midiToFreq(bassMidi);
        const bOsc = ctx.createOscillator();
        const bGain = ctx.createGain();
        const bDur = isWordchain ? (stepDur * 0.92) : (stepDur * 1.45);

        bOsc.type = 'triangle';
        bOsc.frequency.setValueAtTime(bFreq, t);

        bGain.gain.setValueAtTime(0.0001, t);
        bGain.gain.linearRampToValueAtTime(isWordchain ? 0.28 : 0.25, t + 0.008);
        bGain.gain.exponentialRampToValueAtTime(0.0001, t + bDur);

        bOsc.connect(bGain);
        bGain.connect(_bgmFilter);
        bOsc.start(t);
        bOsc.stop(t + bDur + 0.02);
      }

      // ── 4. 소프트 포켓 퍼커션 (킥 + 림샷 스네어 + 브러시 하이햇) ──
      const isKick = isWordchain ? (barStep % 4 === 0) : (barStep === 0 || barStep === 6 || barStep === 8);
      if (isKick) {
        const kOsc = ctx.createOscillator();
        const kGain = ctx.createGain();
        kOsc.type = 'sine';
        kOsc.frequency.setValueAtTime(108, t);
        kOsc.frequency.exponentialRampToValueAtTime(42, t + 0.075);

        kGain.gain.setValueAtTime(0.0001, t);
        kGain.gain.linearRampToValueAtTime(isWordchain ? 0.24 : 0.20, t + 0.004);
        kGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);

        kOsc.connect(kGain);
        kGain.connect(_bgmMasterGain);
        kOsc.start(t);
        kOsc.stop(t + 0.1);
      }

      const isSnare = (barStep === 4 || barStep === 12);
      if (isSnare) {
        const noise = _getNoiseBuffer(ctx);
        if (noise) {
          const nSrc = ctx.createBufferSource();
          nSrc.buffer = noise;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(1900, t);
          bp.Q.setValueAtTime(1.1, t);

          const nGain = ctx.createGain();
          nGain.gain.setValueAtTime(0.0001, t);
          nGain.gain.linearRampToValueAtTime(isWordchain ? 0.09 : 0.055, t + 0.003);
          nGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);

          nSrc.connect(bp);
          bp.connect(nGain);
          nGain.connect(_bgmMasterGain);
          nSrc.start(t);
          nSrc.stop(t + 0.07);
        }
      }

      const isHat = (barStep % 2 === 0 && !isKick) || (barStep % 4 === 2) || (!isWordchain && barStep === 15);
      if (isHat) {
        const noise = _getNoiseBuffer(ctx);
        if (noise) {
          const hSrc = ctx.createBufferSource();
          hSrc.buffer = noise;
          const hp = ctx.createBiquadFilter();
          hp.type = 'highpass';
          hp.frequency.setValueAtTime(7500, t);

          const hGain = ctx.createGain();
          const hatVol = (barStep === 15) ? 0.015 : (isWordchain ? 0.04 : 0.025);
          hGain.gain.setValueAtTime(0.0001, t);
          hGain.gain.linearRampToValueAtTime(hatVol, t + 0.002);
          hGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.028);

          hSrc.connect(hp);
          hp.connect(hGain);
          hGain.connect(_bgmMasterGain);
          hSrc.start(t);
          hSrc.stop(t + 0.032);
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
      _bgmMasterGain.gain.setTargetAtTime(_bgmMuted ? 0 : _bgmVolume * 0.28, _ctx.currentTime, 0.03);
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
    playSeotdaRematch
  };
})();
