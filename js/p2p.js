/**
 * p2p.js - PeerJS 다중 P2P 래퍼 (호스트 중심 Star Topology, 최대 9명 지원)
 * (Wi-Fi 초고속 직결 + LTE/5G 대칭형 NAT TURN 릴레이 완벽 하이브리드 지원)
 * - remoteDescription 적용 전 도착한 ICE 후보 큐잉
 * - 시도 ID(attemptId) 기반 단계별 무민감정보(비밀키/토큰/원본SDP/IP 제외) 진단 로그
 * - 연결 취소/재시도 시 타이머 및 기존 Peer/Connection 완전 정리
 */
const P2P = (() => {
  'use strict';

  let _peer = null;
  let _isHost = false;
  let _peerId = null;

  // 룸 네임스페이스 프리픽스 (전 세계 PeerJS 공용 브로커 충돌 방지)
  const ROOM_PREFIX = 'kr-arcade-v2-';

  // 호스트: 여러 게스트 연결 관리 (Map: peerId -> conn)
  const _conns = new Map();
  // 게스트: 호스트와의 단일 연결
  let _hostConn = null;

  // 핸들러들
  const _msgHandlers = [];
  const _discHandlers = [];
  let _onGuestJoinCb = null;
  let _onGuestLeaveCb = null;

  const MAX_GUESTS = 8; // 호스트 1명 + 게스트/관전자 8명 = 최대 9명

  // IP 보호 모드 (true 시 ICE 후보를 TURN 중계 전용으로 제한)
  let _relayOnly = false;
  try {
    _relayOnly = typeof localStorage !== 'undefined' && localStorage.getItem('arcade_p2p_relay_only') === '1';
  } catch (_) {}

  // 수신 payload 정제 상수 및 호스트 측 피어별 속도 제한
  const MAX_INCOMING_STR_LEN = 1048576; // 1MB (캐치마인드 캔버스 스냅샷 허용, 거대 DoS 차단)
  const MAX_INCOMING_DEPTH = 24;
  const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const _peerRateMap = new Map();
  const _authorizedGuests = new Set();
  const RATE_WINDOW_MS = 2000;
  const RATE_MAX_MSGS = 180;
  const RATE_MAX_CONTROL_MSGS = 20;

  function _sanitizeIncomingPayload(val, depth = 0) {
    if (depth > MAX_INCOMING_DEPTH) return undefined;
    if (val === null || val === undefined) return val;
    const t = typeof val;
    if (t === 'string') {
      return val.length > MAX_INCOMING_STR_LEN ? val.slice(0, MAX_INCOMING_STR_LEN) : val;
    }
    if (t === 'number') {
      return Number.isFinite(val) ? val : null;
    }
    if (t === 'boolean') return val;
    if (Array.isArray(val)) {
      const maxItems = Math.min(val.length, 4096);
      const out = [];
      for (let i = 0; i < maxItems; i++) {
        const clean = _sanitizeIncomingPayload(val[i], depth + 1);
        if (clean !== undefined) out.push(clean);
      }
      return out;
    }
    if (t === 'object') {
      if (typeof ArrayBuffer !== 'undefined' && (val instanceof ArrayBuffer || ArrayBuffer.isView(val))) {
        return undefined;
      }
      const out = {};
      const keys = Object.keys(val);
      const maxKeys = Math.min(keys.length, 512);
      for (let i = 0; i < maxKeys; i++) {
        const k = keys[i];
        if (DANGEROUS_KEYS.has(k)) continue;
        const clean = _sanitizeIncomingPayload(val[k], depth + 1);
        if (clean !== undefined) out[k] = clean;
      }
      return out;
    }
    return undefined;
  }

  function _checkHostPeerRate(peerId, msgType) {
    const now = Date.now();
    let rec = _peerRateMap.get(peerId);
    if (!rec || (now - rec.winStart >= RATE_WINDOW_MS)) {
      rec = { winStart: now, total: 0, ctrl: 0, strikes: rec ? rec.strikes : 0 };
      _peerRateMap.set(peerId, rec);
    }
    rec.total++;
    if (msgType === 'guest_hello' || msgType === 'chat_msg' || msgType === 'profile_emoji') {
      rec.ctrl++;
    }
    if (rec.total > RATE_MAX_MSGS || rec.ctrl > RATE_MAX_CONTROL_MSGS) {
      rec.strikes++;
      if (rec.strikes >= 4) {
        console.warn('[P2P] 메시지 폭주 피어 차단:', peerId);
        kickGuest(peerId);
      }
      return false;
    }
    return true;
  }

  function _generateSecureRoomCode() {
    try {
      if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        const buf = new Uint32Array(1);
        const limit = 0x100000000 - (0x100000000 % 9000);
        let n = 0;
        do {
          crypto.getRandomValues(buf);
          n = buf[0];
        } while (n >= limit);
        return String(1000 + (n % 9000));
      }
    } catch (_) {}
    return String(Math.floor(1000 + Math.random() * 9000));
  }

  // 비동기 join/host 제어 토큰 및 타이머 추적
  let _activeJoinToken = 0;
  let _activeHostToken = 0;
  const _joinTimers = new Set();
  const _hostTimers = new Set();

  // 무민감정보(비밀키/토큰/원본 SDP/IP 제외) 진단 로그 링 버퍼
  const _diagLogs = [];
  const MAX_DIAG_LOGS = 200;

  function _recordDiag(attemptId, stage, detail = {}) {
    const entry = {
      ts: new Date().toISOString(),
      attemptId: attemptId || 'global',
      stage,
      ...detail
    };
    _diagLogs.push(entry);
    if (_diagLogs.length > MAX_DIAG_LOGS) {
      _diagLogs.shift();
    }
    try {
      console.log(`[P2P][${entry.attemptId}][${stage}]`, JSON.stringify(detail));
    } catch (_) {}
    return entry;
  }

  function _summarizeCandidate(cand) {
    const raw = cand && typeof cand === 'object' ? cand.candidate : cand;
    if (!raw || typeof raw !== 'string') return { empty: true };
    const parts = raw.trim().split(/\s+/);
    // SDP candidate format: candidate:<foundation> <component> <protocol> <priority> <ip> <port> typ <type> ...
    const proto = parts[2] ? parts[2].toLowerCase() : 'unknown';
    const port = parts[5] ? Number(parts[5]) || null : null;
    const typIdx = parts.indexOf('typ');
    const candType = (typIdx !== -1 && parts[typIdx + 1]) ? parts[typIdx + 1] : 'unknown';
    return { candType, proto, port };
  }

  function _sanitizeTurnUrl(urlStr) {
    if (!urlStr || typeof urlStr !== 'string') return '';
    return urlStr.split('?')[0];
  }

  /* ── 🛡️ RTCPeerConnection 전역 ICE 후보 큐잉 & 무민감정보 상태 계측 ── */
  function _installRtcSafeQueue() {
    if (typeof window === 'undefined' || !window.RTCPeerConnection) return;
    const OrigPC = window.RTCPeerConnection;
    if (OrigPC.__gachiPatched) return;

    const origSetRemote = OrigPC.prototype.setRemoteDescription;
    const origAddIce = OrigPC.prototype.addIceCandidate;

    OrigPC.prototype.setRemoteDescription = function (desc, ...rest) {
      if (!this.__gachiPendingIce) this.__gachiPendingIce = [];
      if (!this.__gachiStats) {
        this.__gachiStats = {
          earlyQueued: 0,
          earlyFlushed: 0,
          earlyFailed: 0,
          candCounts: { host: 0, srflx: 0, prflx: 0, relay: 0 },
          relayProtocols: [],
          iceErrors: [],
          lastIceState: this.iceConnectionState || 'new',
          lastConnState: this.connectionState || 'new'
        };
      }
      this.__gachiSettingRemoteDesc = true;
      const descType = desc && desc.type ? desc.type : 'unknown';
      const attemptId = this.__gachiAttemptId || null;
      if (attemptId) {
        _recordDiag(attemptId, 'webrtc_srd_start', { descType });
      }

      return Promise.resolve(origSetRemote.call(this, desc, ...rest))
        .then((res) => {
          this.__gachiSettingRemoteDesc = false;
          if (attemptId) {
            _recordDiag(attemptId, 'webrtc_srd_done', {
              descType,
              queuedCount: this.__gachiPendingIce.length
            });
          }
          if (this.signalingState !== 'closed' && this.__gachiPendingIce.length > 0) {
            const queued = this.__gachiPendingIce.splice(0, this.__gachiPendingIce.length);
            return queued.reduce((chain, cand) => {
              return chain.then(() => {
                if (this.signalingState === 'closed') return;
                return Promise.resolve(origAddIce.call(this, cand))
                  .then(() => {
                    this.__gachiStats.earlyFlushed++;
                  })
                  .catch(() => {
                    this.__gachiStats.earlyFailed++;
                  });
              });
            }, Promise.resolve()).then(() => res);
          }
          return res;
        })
        .catch((err) => {
          this.__gachiSettingRemoteDesc = false;
          if (attemptId) {
            _recordDiag(attemptId, 'webrtc_srd_error', {
              descType,
              message: err && err.message ? err.message : 'setRemoteDescription failed'
            });
          }
          throw err;
        });
    };

    OrigPC.prototype.addIceCandidate = function (cand, ...rest) {
      if (!this.__gachiPendingIce) this.__gachiPendingIce = [];
      if (!this.__gachiStats) {
        this.__gachiStats = {
          earlyQueued: 0,
          earlyFlushed: 0,
          earlyFailed: 0,
          candCounts: { host: 0, srflx: 0, prflx: 0, relay: 0 },
          relayProtocols: [],
          iceErrors: [],
          lastIceState: this.iceConnectionState || 'new',
          lastConnState: this.connectionState || 'new'
        };
      }
      if (this.signalingState === 'closed') {
        return Promise.resolve();
      }
      // remoteDescription 적용 전 또는 setRemoteDescription 진행 중에 도착한 ICE 후보를 FIFO 큐에 보관
      if (!this.remoteDescription || this.__gachiSettingRemoteDesc) {
        this.__gachiPendingIce.push(cand);
        this.__gachiStats.earlyQueued++;
        if (this.__gachiAttemptId) {
          _recordDiag(this.__gachiAttemptId, 'webrtc_ice_queued_before_remote', {
            ..._summarizeCandidate(cand),
            queuedTotal: this.__gachiStats.earlyQueued
          });
        }
        return Promise.resolve();
      }
      return origAddIce.call(this, cand, ...rest);
    };

    OrigPC.__gachiPatched = true;
  }

  function _attachPcTelemetry(pc, attemptId) {
    if (!pc || pc.__gachiTelemetryAttached) return;
    pc.__gachiTelemetryAttached = true;
    pc.__gachiAttemptId = attemptId || null;
    if (!pc.__gachiStats) {
      pc.__gachiStats = {
        earlyQueued: 0,
        earlyFlushed: 0,
        earlyFailed: 0,
        candCounts: { host: 0, srflx: 0, prflx: 0, relay: 0 },
        relayProtocols: [],
        iceErrors: [],
        lastIceState: pc.iceConnectionState || 'new',
        lastConnState: pc.connectionState || 'new'
      };
    }

    pc.addEventListener('icecandidate', (e) => {
      if (e.candidate) {
        const typ = e.candidate.type || 'unknown';
        pc.__gachiStats.candCounts[typ] = (pc.__gachiStats.candCounts[typ] || 0) + 1;
        if (typ === 'relay') {
          const rp = e.candidate.relayProtocol || e.candidate.protocol || 'unknown';
          if (!pc.__gachiStats.relayProtocols.includes(rp)) {
            pc.__gachiStats.relayProtocols.push(rp);
          }
        }
      } else if (pc.__gachiAttemptId) {
        _recordDiag(pc.__gachiAttemptId, 'webrtc_ice_gathering_complete', {
          candCounts: pc.__gachiStats.candCounts,
          relayProtocols: pc.__gachiStats.relayProtocols
        });
      }
    });

    pc.addEventListener('icecandidateerror', (e) => {
      if (pc.__gachiStats.iceErrors.length < 10) {
        pc.__gachiStats.iceErrors.push({
          url: _sanitizeTurnUrl(e.url || ''),
          errorCode: e.errorCode || 0
        });
      }
    });

    pc.addEventListener('iceconnectionstatechange', () => {
      pc.__gachiStats.lastIceState = pc.iceConnectionState;
      if (pc.__gachiAttemptId) {
        _recordDiag(pc.__gachiAttemptId, 'webrtc_ice_state', {
          iceState: pc.iceConnectionState
        });
      }
    });

    pc.addEventListener('connectionstatechange', () => {
      pc.__gachiStats.lastConnState = pc.connectionState;
      if (pc.__gachiAttemptId) {
        _recordDiag(pc.__gachiAttemptId, 'webrtc_conn_state', {
          connState: pc.connectionState
        });
      }
    });
  }

  async function _collectSelectedPairSummary(pc) {
    if (!pc || typeof pc.getStats !== 'function') return null;
    try {
      const stats = await pc.getStats();
      const cands = {};
      let activePair = null;
      stats.forEach((s) => {
        if (s.type === 'local-candidate' || s.type === 'remote-candidate') {
          cands[s.id] = {
            type: s.candidateType || 'unknown',
            protocol: s.protocol || 'unknown',
            relayProtocol: s.relayProtocol || null
          };
        }
        if (s.type === 'candidate-pair' && (s.nominated || s.state === 'succeeded')) {
          activePair = {
            state: s.state,
            localId: s.localCandidateId,
            remoteId: s.remoteCandidateId
          };
        }
      });
      if (!activePair) return null;
      return {
        state: activePair.state,
        local: cands[activePair.localId] || null,
        remote: cands[activePair.remoteId] || null
      };
    } catch (_) {
      return null;
    }
  }

  _installRtcSafeQueue();

  // 🌟 전용 Metered TURN & STUN 서버 설정 (UDP + TCP + TLS/443 하이브리드 지원)
  const ICE_CONFIG = {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun.relay.metered.ca:80" },
      {
        urls: "turn:standard.relay.metered.ca:80",
        username: "8e667ca1e800004d636c0d8a",
        credential: "+AKW3QA+XCcdCfcf"
      },
      {
        urls: "turn:standard.relay.metered.ca:80?transport=tcp",
        username: "8e667ca1e800004d636c0d8a",
        credential: "+AKW3QA+XCcdCfcf"
      },
      {
        urls: "turn:standard.relay.metered.ca:443",
        username: "8e667ca1e800004d636c0d8a",
        credential: "+AKW3QA+XCcdCfcf"
      },
      {
        urls: "turn:standard.relay.metered.ca:443?transport=tcp",
        username: "8e667ca1e800004d636c0d8a",
        credential: "+AKW3QA+XCcdCfcf"
      },
      {
        urls: "turns:standard.relay.metered.ca:443?transport=tcp",
        username: "8e667ca1e800004d636c0d8a",
        credential: "+AKW3QA+XCcdCfcf"
      }
    ],
    iceCandidatePoolSize: 10
  };

  function _getIceConfig() {
    return {
      ...ICE_CONFIG,
      iceTransportPolicy: _relayOnly ? 'relay' : 'all'
    };
  }

  function setRelayOnly(enabled) {
    _relayOnly = !!enabled;
    try {
      if (typeof localStorage !== 'undefined') {
        if (_relayOnly) localStorage.setItem('arcade_p2p_relay_only', '1');
        else localStorage.removeItem('arcade_p2p_relay_only');
      }
    } catch (_) {}
    return _relayOnly;
  }

  function isRelayOnly() {
    return _relayOnly;
  }

  function _scheduleJoinTimer(fn, ms) {
    const t = setTimeout(() => {
      _joinTimers.delete(t);
      fn();
    }, ms);
    _joinTimers.add(t);
    return t;
  }

  function _clearJoinTimers() {
    _joinTimers.forEach((t) => clearTimeout(t));
    _joinTimers.clear();
  }

  function _scheduleHostTimer(fn, ms) {
    const t = setTimeout(() => {
      _hostTimers.delete(t);
      fn();
    }, ms);
    _hostTimers.add(t);
    return t;
  }

  function _clearHostTimers() {
    _hostTimers.forEach((t) => clearTimeout(t));
    _hostTimers.clear();
  }

  function _destroyPeerQuietly() {
    if (_hostConn) {
      _hostConn.__gachiSuppressDisc = true;
      try { _hostConn.close(); } catch (_) {}
      _hostConn = null;
    }
    _conns.forEach((conn) => {
      conn.__gachiSuppressDisc = true;
      try { conn.close(); } catch (_) {}
    });
    _conns.clear();
    _peerRateMap.clear();
    _authorizedGuests.clear();
    if (_peer) {
      try { _peer.destroy(); } catch (_) {}
      _peer = null;
    }
  }

  /* ── 💓 하트비트 & Ping/Pong 활성 감지 (1.5초 주기 / 4.5초 무응답 시 연결 끊김 판정) ── */
  const LIVENESS_PING_MS = 1500;
  const LIVENESS_TIMEOUT_MS = 4500;
  const SIGNAL_HEARTBEAT_TICKS = 13; // ~19.5초마다 시그널링 WS HEARTBEAT
  let _heartbeatInterval = null;
  let _heartbeatTicks = 0;

  function _startHeartbeat() {
    _stopHeartbeat();
    _heartbeatTicks = 0;
    _heartbeatInterval = setInterval(() => {
      try {
        _heartbeatTicks++;
        // 1. PeerJS 시그널링 서버 웹소켓 연결 유지 (~20초 주기)
        if (_heartbeatTicks % SIGNAL_HEARTBEAT_TICKS === 0 && _peer && _peer.socket) {
          if (_peer.socket._ws && _peer.socket._ws.readyState === WebSocket.OPEN) {
            try {
              _peer.socket._ws.send(JSON.stringify({ type: 'HEARTBEAT' }));
            } catch (e) { console.warn('[P2P] ws heartbeat warn:', e); }
          }
        }

        // 2. 활성 WebRTC DataChannel Ping/Pong 및 무응답(반개방/강제종료) 감지
        const now = Date.now();
        if (_isHost) {
          Array.from(_conns.entries()).forEach(([pid, conn]) => {
            if (!conn) return;
            const lastSeen = conn.__gachiLastSeen || now;
            if (!conn.open || (now - lastSeen > LIVENESS_TIMEOUT_MS)) {
              console.warn('[P2P] 호스트: 게스트 응답 시간 초과(liveness timeout):', pid, 'gapMs:', now - lastSeen);
              try { conn.close(); } catch (e) { console.warn('[P2P] host stale close warn:', e); }
              if (typeof conn.__gachiNotifyLeaveOnce === 'function') {
                conn.__gachiNotifyLeaveOnce();
              }
              return;
            }
            try { conn.send({ type: '__ping__', t: now }); } catch (e) { console.warn('[P2P] host ping warn:', e); }
          });
        } else if (_hostConn && _hostConn.__gachiEstablished) {
          const lastSeen = _hostConn.__gachiLastSeen || now;
          if (!_hostConn.open || (now - lastSeen > LIVENESS_TIMEOUT_MS)) {
            console.warn('[P2P] 게스트: 호스트 응답 시간 초과(liveness timeout), gapMs:', now - lastSeen);
            const deadConn = _hostConn;
            try { deadConn.close(); } catch (e) { console.warn('[P2P] guest stale close warn:', e); }
            if (typeof deadConn.__gachiNotifyDiscOnce === 'function') {
              deadConn.__gachiNotifyDiscOnce();
            }
          } else {
            try { _hostConn.send({ type: '__ping__', t: now }); } catch (e) { console.warn('[P2P] guest ping warn:', e); }
          }
        }
      } catch (err) {
        console.warn('[P2P] heartbeat warn:', err);
      }
    }, LIVENESS_PING_MS);
  }

  function _stopHeartbeat() {
    if (_heartbeatInterval) {
      clearInterval(_heartbeatInterval);
      _heartbeatInterval = null;
    }
  }

  /* ── 룸 코드 <-> 실제 Peer ID 변환 (공백 완전 제거 & trim) ── */
  function _codeToPeerId(code) {
    const clean = String(code || '').replace(/\s+/g, '').trim();
    return `${ROOM_PREFIX}${clean}`;
  }

  function _peerIdToCode(peerId) {
    if (peerId && peerId.startsWith(ROOM_PREFIX)) {
      return peerId.slice(ROOM_PREFIX.length).replace(/\s+/g, '').trim();
    }
    return String(peerId || '').replace(/\s+/g, '').trim();
  }

  /* ── 호스트 측: 게스트 연결 설정 (내부 예외 처리 및 견고한 수락 보장) ── */
  function _setupHostGuestConn(conn) {
    if (!conn) return;
    const peerId = conn.peer;

    if (conn.peerConnection) {
      _attachPcTelemetry(conn.peerConnection, `host-in-${String(peerId || '').slice(0, 8)}`);
    }

    if (_conns.size >= MAX_GUESTS) {
      console.warn('[P2P] 방 인원 초과(최대 9명). 연결 거부:', peerId);
      try {
        const rejectFull = () => {
          try { conn.send({ type: 'room_full', message: '방 인원이 가득 찼습니다 (최대 9명).' }); } catch (_) {}
          setTimeout(() => { try { conn.close(); } catch (_) {} }, 300);
        };
        if (conn.open) rejectFull();
        else conn.on('open', rejectFull);
      } catch (e) {
        console.error('[P2P] room_full reject err:', e);
      }
      return;
    }

    console.log('[P2P] 호스트: 게스트 연결 요청 감지 및 수락 처리 시작:', peerId);

    const handleOpen = () => {
      try {
        console.log('[P2P] 호스트: 게스트 연결 채널 open 성공:', peerId);
        conn.__gachiLastSeen = Date.now();
        _conns.set(peerId, conn);

        if (typeof _onGuestJoinCb === 'function') {
          _onGuestJoinCb(peerId);
        }
      } catch (err) {
        console.error('[P2P] host guest open callback err:', err);
      }
    };

    conn.__gachiLastSeen = Date.now();
    if (conn.open) {
      handleOpen();
    } else {
      conn.on('open', handleOpen);
    }

    conn.on('data', (raw) => {
      conn.__gachiLastSeen = Date.now();
      if (raw && typeof raw === 'object') {
        if (raw.type === '__ping__') {
          try { if (conn.open) conn.send({ type: '__pong__', t: raw.t || Date.now() }); } catch (e) { console.warn('[P2P] host pong warn:', e); }
          return;
        }
        if (raw.type === '__pong__') {
          return;
        }
      }
      const clean = _sanitizeIncomingPayload(raw);
      if (!clean || typeof clean !== 'object') return;
      if (clean.type !== 'guest_hello' && !_authorizedGuests.has(peerId)) {
        return; // 미인증 게스트의 채팅/게임 패킷 차단
      }
      if (!_checkHostPeerRate(peerId, clean.type)) return;
      try {
        _msgHandlers.forEach(fn => {
          try { fn(clean, peerId); } catch (e) { console.error('[P2P] host msg handler err:', e); }
        });
      } catch (err) {
        console.error('[P2P] host on data fatal err:', err);
      }
    });

    let leaveNotified = false;
    const notifyGuestLeaveOnce = () => {
      if (leaveNotified) return;
      leaveNotified = true;
      _conns.delete(peerId);
      _peerRateMap.delete(peerId);
      _authorizedGuests.delete(peerId);
      if (!conn.__gachiSuppressDisc && typeof _onGuestLeaveCb === 'function') {
        _onGuestLeaveCb(peerId);
      }
    };
    conn.__gachiNotifyLeaveOnce = notifyGuestLeaveOnce;

    conn.on('close', () => {
      try {
        console.log('[P2P] 호스트: 게스트 연결 종료:', peerId);
        notifyGuestLeaveOnce();
      } catch (err) {
        console.error('[P2P] host guest close handler err:', err);
      }
    });

    conn.on('error', (err) => {
      try {
        console.warn('[P2P] 호스트: 게스트 conn error 발생:', peerId, err);
        notifyGuestLeaveOnce();
      } catch (e) {
        console.error('[P2P] host guest error handler fail:', e);
      }
    });
  }

  /* ── 게스트 측: 호스트 연결 설정 ── */
  function _setupGuestHostConn(conn, attemptId) {
    if (!conn) return;
    _hostConn = conn;
    if (conn.peerConnection) {
      _attachPcTelemetry(conn.peerConnection, attemptId);
    }

    conn.__gachiLastSeen = Date.now();
    conn.on('data', (raw) => {
      conn.__gachiLastSeen = Date.now();
      if (raw && typeof raw === 'object') {
        if (raw.type === '__ping__') {
          try { if (conn.open) conn.send({ type: '__pong__', t: raw.t || Date.now() }); } catch (e) { console.warn('[P2P] guest pong warn:', e); }
          return;
        }
        if (raw.type === '__pong__') {
          return;
        }
      }
      const clean = _sanitizeIncomingPayload(raw);
      if (!clean || typeof clean !== 'object') return;
      try {
        _msgHandlers.forEach(fn => {
          try { fn(clean, 'host'); } catch (e) { console.error('[P2P] guest msg handler err:', e); }
        });
      } catch (err) {
        console.error('[P2P] guest on data err:', err);
      }
    });

    let discNotified = false;
    const notifyHostDiscOnce = () => {
      if (_hostConn === conn) _hostConn = null;
      if (!discNotified && conn.__gachiEstablished && !conn.__gachiSuppressDisc) {
        discNotified = true;
        _discHandlers.forEach(fn => { try { fn('host'); } catch (e) { console.warn('[P2P] disc handler err:', e); } });
      }
    };
    conn.__gachiNotifyDiscOnce = notifyHostDiscOnce;

    conn.on('close', () => {
      try {
        console.log('[P2P] 게스트: 호스트와의 연결 종료 (established:', !!conn.__gachiEstablished, ')');
        notifyHostDiscOnce();
      } catch (err) {
        console.error('[P2P] guest close err:', err);
      }
    });

    conn.on('error', (err) => {
      console.warn('[P2P] 게스트: 호스트 conn error:', err);
    });
  }

  /* ── 방 만들기 (호스트) ── */
  function host(onGuestJoin, onGuestLeave, customRoomCode) {
    _activeJoinToken++;
    _clearJoinTimers();
    _clearHostTimers();
    const myHostToken = ++_activeHostToken;

    _isHost = true;
    _onGuestJoinCb = onGuestJoin;
    _onGuestLeaveCb = onGuestLeave;
    _conns.clear();

    return new Promise((resolve, reject) => {
      if (typeof Peer === 'undefined') {
        reject(new Error('PeerJS 라이브러리를 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.'));
        return;
      }

      let attempts = 0;
      const MAX_ATTEMPTS = 12;
      let settled = false;

      function isStale() {
        return settled || myHostToken !== _activeHostToken;
      }

      function tryCreate() {
        if (isStale()) return;
        attempts++;
        if (attempts > MAX_ATTEMPTS) {
          settled = true;
          _clearHostTimers();
          reject(new Error('방 생성 실패: 잠시 후 다시 시도해 주세요.'));
          return;
        }

        _destroyPeerQuietly();

        const code = (customRoomCode && /^\d{4}$/.test(String(customRoomCode).trim()))
          ? String(customRoomCode).trim()
          : _generateSecureRoomCode();
        const fullPeerId = _codeToPeerId(code);

        const peer = new Peer(fullPeerId, {
          debug: 1,
          config: _getIceConfig()
        });
        _peer = peer;

        peer.on('connection', (conn) => {
          if (myHostToken !== _activeHostToken) return;
          console.log('[P2P] 호스트가 새로운 게스트 접속 요청을 감지함:', conn ? conn.peer : 'unknown');
          try {
            _setupHostGuestConn(conn);
          } catch (e) {
            console.error('[P2P] _setupHostGuestConn 오류:', e);
          }
        });

        const openTimeout = _scheduleHostTimer(() => {
          if (isStale() || _peer !== peer) return;
          settled = true;
          _destroyPeerQuietly();
          reject(new Error('PeerJS 시그널링 서버 응답 없음. 네트워크 상태를 확인하세요.'));
        }, 15000);

        peer.on('open', (id) => {
          clearTimeout(openTimeout);
          _hostTimers.delete(openTimeout);
          if (isStale() || _peer !== peer) return;
          settled = true;
          _peerId = id;
          console.log('[P2P] 방 생성 완료! 코드:', code, '(PeerID:', id, ')');
          _startHeartbeat();
          resolve(code);
        });

        peer.on('error', (err) => {
          clearTimeout(openTimeout);
          _hostTimers.delete(openTimeout);
          if (isStale() || _peer !== peer) return;
          if (err && err.type === 'unavailable-id') {
            if (customRoomCode && attempts <= MAX_ATTEMPTS) {
              console.log(`[P2P] 방장 위임 코드 (${customRoomCode}) 해제 대기 중... 재시도 (${attempts}/${MAX_ATTEMPTS})`);
              _scheduleHostTimer(tryCreate, 400);
              return;
            }
            console.log('[P2P] 방 코드 중복 감지, 다른 코드로 재시도...', code);
            _scheduleHostTimer(tryCreate, 200);
          } else {
            settled = true;
            _destroyPeerQuietly();
            console.error('[P2P] host error:', err);
            reject(new Error((err && err.message) || '방 생성 오류'));
          }
        });
      }

      tryCreate();
    });
  }

  /* ── 방 참가 (게스트 - 단계별 진단, ICE 큐잉, 타임아웃 및 깔끔한 재시도 지원) ── */
  function join(roomCode, options = {}) {
    _clearJoinTimers();
    const myJoinToken = ++_activeJoinToken;
    _isHost = false;

    const cleanCode = String(roomCode || '').replace(/\s+/g, '').trim();
    const targetPeerId = _codeToPeerId(cleanCode);
    const attemptId = options.attemptId || (`join-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`);
    const onProgress = (typeof options.onProgress === 'function') ? options.onProgress : null;
    const MAX_JOIN_ATTEMPTS = (typeof options.maxAttempts === 'number' && options.maxAttempts >= 1) ? options.maxAttempts : 3;
    const ATTEMPT_TIMEOUT_MS = (typeof options.attemptTimeoutMs === 'number' && options.attemptTimeoutMs >= 1000) ? options.attemptTimeoutMs : 8500;

    return new Promise((resolve, reject) => {
      if (typeof Peer === 'undefined') {
        const err = new Error('PeerJS 라이브러리를 불러오지 못했습니다.');
        err.stage = 'signaling_init';
        err.attemptId = attemptId;
        _recordDiag(attemptId, 'join_failed', { stage: err.stage, reason: 'peerjs_missing' });
        reject(err);
        return;
      }

      let attempts = 0;
      let settled = false;
      let currentStage = 'signaling_init';
      let lastPcStats = null;

      function isStale() {
        return settled || myJoinToken !== _activeJoinToken;
      }

      function emitProgress(stage, detail = {}) {
        currentStage = stage;
        _recordDiag(attemptId, stage, { attempt: attempts, maxAttempts: MAX_JOIN_ATTEMPTS, ...detail });
        if (onProgress) {
          try {
            onProgress({ attemptId, stage, attempt: attempts, maxAttempts: MAX_JOIN_ATTEMPTS, ...detail });
          } catch (_) {}
        }
      }

      function makeJoinError(stage, message, errType) {
        const err = new Error(message);
        err.stage = stage;
        err.attemptId = attemptId;
        err.errType = errType || stage;
        err.pcStats = lastPcStats;
        return err;
      }

      function tryConnect() {
        if (isStale()) return;
        attempts++;
        _clearJoinTimers();
        _destroyPeerQuietly();

        emitProgress('signaling_init', { targetPeerId });

        let attemptFinished = false;
        let connOpened = false;
        let activeConn = null;

        const peer = new Peer({
          debug: 1,
          config: _getIceConfig()
        });
        _peer = peer;

        function handleAttemptFailure(stage, errType, message, retryDelayMs = 600, fatal = false) {
          if (isStale() || attemptFinished || _peer !== peer) return;
          attemptFinished = true;
          _clearJoinTimers();

          if (activeConn && activeConn.peerConnection && activeConn.peerConnection.__gachiStats) {
            lastPcStats = { ...activeConn.peerConnection.__gachiStats };
          }
          _recordDiag(attemptId, 'attempt_failed', {
            attempt: attempts,
            maxAttempts: MAX_JOIN_ATTEMPTS,
            stage,
            errType,
            pcStats: lastPcStats
          });

          _destroyPeerQuietly();

          if (!fatal && attempts < MAX_JOIN_ATTEMPTS) {
            _scheduleJoinTimer(tryConnect, retryDelayMs);
            return;
          }

          settled = true;
          const finalErr = makeJoinError(stage, message, errType);
          _recordDiag(attemptId, 'join_failed', {
            stage,
            errType,
            attempts,
            pcStats: lastPcStats
          });
          reject(finalErr);
        }

        const connTimeout = _scheduleJoinTimer(() => {
          if (isStale() || attemptFinished || _peer !== peer) return;
          const stageLabel = connOpened ? 'room_ack' : (currentStage === 'signaling_init' ? 'signaling_open' : 'webrtc_connect');
          const msg = currentStage === 'signaling_init'
            ? '시그널링 서버 응답이 지연되고 있습니다. 네트워크 상태를 확인 후 다시 시도해 주세요.'
            : '방장과의 연결 준비가 시간 초과되었습니다. 방 코드 또는 네트워크(방화벽/NAT)를 확인해 주세요.';
          handleAttemptFailure(stageLabel, 'timeout', msg, 500, false);
        }, ATTEMPT_TIMEOUT_MS);

        peer.on('error', (err) => {
          if (isStale() || attemptFinished || _peer !== peer) return;
          const errType = (err && err.type) ? err.type : 'unknown';
          console.warn(`[P2P][${attemptId}] join peer error:`, errType, err && err.message);

          if (errType === 'peer-unavailable') {
            handleAttemptFailure(
              'signaling_peer_lookup',
              errType,
              '방장(방 코드)을 찾을 수 없습니다. 방이 닫혔거나 코드를 다시 확인해 주세요.',
              1000,
              false
            );
            return;
          }

          if (errType === 'browser-incompatible' || errType === 'invalid-key' || errType === 'invalid-id' || errType === 'ssl-unavailable') {
            handleAttemptFailure(
              'signaling_open',
              errType,
              '브라우저 또는 보안 연결 설정으로 시그널링 연결을 시작할 수 없습니다.',
              0,
              true
            );
            return;
          }

          if (errType === 'network' || errType === 'socket-error' || errType === 'socket-closed' || errType === 'server-error') {
            handleAttemptFailure(
              'signaling_open',
              errType,
              '시그널링 서버 연결에 실패했습니다. 인터넷 연결을 확인 후 다시 시도해 주세요.',
              800,
              attempts >= 2
            );
            return;
          }

          // WebRTC 단일 경고성 오류는 PC state가 실제로 failed 될 때만 즉시 실패 처리
          if (activeConn && activeConn.peerConnection) {
            const pc = activeConn.peerConnection;
            if (pc.iceConnectionState === 'failed' || pc.connectionState === 'failed') {
              handleAttemptFailure(
                'webrtc_connect',
                errType,
                'WebRTC P2P 연결 협상에 실패했습니다. 다시 시도해 주세요.',
                600,
                false
              );
            }
          }
        });

        peer.on('open', (myId) => {
          if (isStale() || attemptFinished || _peer !== peer) return;
          _peerId = myId;
          emitProgress('signaling_open', { myIdPrefix: String(myId).slice(0, 8) });
          emitProgress('webrtc_offer', { targetPeerId });

          let conn;
          try {
            conn = peer.connect(targetPeerId, { reliable: true });
          } catch (e) {
            handleAttemptFailure('webrtc_offer', 'connect_throw', 'P2P 연결 채널 생성에 실패했습니다.', 600, false);
            return;
          }

          if (!conn) {
            handleAttemptFailure('webrtc_offer', 'connect_null', 'P2P 연결 채널을 초기화하지 못했습니다.', 600, false);
            return;
          }

          activeConn = conn;
          conn.__gachiEstablished = false;
          _setupGuestHostConn(conn, attemptId);

          if (conn.peerConnection) {
            const pc = conn.peerConnection;
            const onPcFailCheck = () => {
              if (isStale() || attemptFinished || _peer !== peer) return;
              if (pc.iceConnectionState === 'failed' || pc.connectionState === 'failed') {
                handleAttemptFailure(
                  'webrtc_ice',
                  'ice_failed',
                  '방장과의 WebRTC ICE/DTLS 연결에 실패했습니다. 네트워크(방화벽/NAT)를 확인 후 다시 시도해 주세요.',
                  700,
                  false
                );
              }
            };
            pc.addEventListener('iceconnectionstatechange', onPcFailCheck);
            pc.addEventListener('connectionstatechange', onPcFailCheck);
          }

          conn.on('open', async () => {
            if (isStale() || attemptFinished || _peer !== peer) return;
            attemptFinished = true;
            connOpened = true;
            settled = true;
            clearTimeout(connTimeout);
            _clearJoinTimers();
            conn.__gachiEstablished = true;
            conn.__gachiLastSeen = Date.now();

            const pc = conn.peerConnection || null;
            const selectedPair = await _collectSelectedPairSummary(pc);
            const pcStats = pc && pc.__gachiStats ? { ...pc.__gachiStats } : null;
            emitProgress('datachannel_open', {
              label: conn.label,
              selectedPair,
              pcStats
            });
            _startHeartbeat();
            resolve({ attemptId, myId, attempts, selectedPair, pcStats });
          });

          conn.on('error', (err) => {
            if (isStale() || attemptFinished || _peer !== peer) return;
            handleAttemptFailure(
              'webrtc_connect',
              (err && err.type) || 'conn_error',
              '방장과의 데이터 채널 연결 중 오류가 발생했습니다.',
              700,
              false
            );
          });

          conn.on('close', () => {
            if (isStale() || attemptFinished || connOpened || _peer !== peer) return;
            handleAttemptFailure(
              'webrtc_connect',
              'conn_closed_before_open',
              '연결 채널이 열리기 전에 종료되었습니다.',
              700,
              false
            );
          });
        });
      }

      tryConnect();
    });
  }

  function cancelJoin() {
    _activeJoinToken++;
    _clearJoinTimers();
    _recordDiag('cancel', 'join_cancelled', {});
    _destroyPeerQuietly();
  }

  function getDiagnostics() {
    return _diagLogs.slice();
  }

  function clearDiagnostics() {
    _diagLogs.length = 0;
  }

  /* ── 데이터 전송 (단일 전송, 전체 브로드캐스트, 발신자 제외 릴레이) ── */
  function send(data, targetPeerId, excludePeerId) {
    if (_isHost) {
      if (targetPeerId) {
        const conn = _conns.get(targetPeerId);
        if (conn && conn.open) {
          try { conn.send(data); return true; } catch (e) { return false; }
        }
        return false;
      }
      // 전체 브로드캐스트 (미인증 피어 및 excludePeerId 제외)
      let sentCount = 0;
      _conns.forEach((conn, peerId) => {
        if (!_authorizedGuests.has(peerId)) return;
        if (excludePeerId && String(peerId) === String(excludePeerId)) return;
        if (conn && conn.open) {
          try {
            conn.send(data);
            sentCount++;
          } catch (e) {
            console.error('[P2P] Broadcast error to', peerId, e);
          }
        }
      });
      return sentCount > 0;
    } else {
      if (_hostConn && _hostConn.open) {
        try { _hostConn.send(data); return true; } catch (e) { return false; }
      }
      return false;
    }
  }

  /* ── 핸들러 관리 ── */
  function onMessage(fn) {
    if (fn && !_msgHandlers.includes(fn)) _msgHandlers.push(fn);
  }
  function offMessage(fn) {
    const i = _msgHandlers.indexOf(fn);
    if (i !== -1) _msgHandlers.splice(i, 1);
  }
  function setMessageHandler(fn) {
    _msgHandlers.length = 0;
    if (fn) _msgHandlers.push(fn);
  }

  function onDisconnect(fn) {
    if (fn && !_discHandlers.includes(fn)) _discHandlers.push(fn);
  }
  function offDisconnect(fn) {
    const i = _discHandlers.indexOf(fn);
    if (i !== -1) _discHandlers.splice(i, 1);
  }

  function isConnected() {
    if (_isHost) return _conns.size > 0;
    return !!_hostConn && _hostConn.open === true;
  }
  function isHost() { return _isHost; }
  function setIsHost(val) { _isHost = !!val; }
  function getMyId() { return _peerId; }
  function getGuestCount() { return _conns.size; }

  function authorizeGuest(peerId) {
    if (peerId) _authorizedGuests.add(peerId);
  }
  function revokeGuestAuth(peerId) {
    if (peerId) _authorizedGuests.delete(peerId);
  }
  function isGuestAuthorized(peerId) {
    return !!peerId && _authorizedGuests.has(peerId);
  }
  function getAuthorizedPeers() {
    return Array.from(_authorizedGuests);
  }

  /* ── 특정 게스트 강퇴 (연결 강제 종료) ── */
  function kickGuest(peerId) {
    _peerRateMap.delete(peerId);
    _authorizedGuests.delete(peerId);
    const conn = _conns.get(peerId);
    if (conn) {
      conn.__gachiSuppressDisc = true;
      try { conn.close(); } catch (_) {}
      _conns.delete(peerId);
    }
  }

  function destroy() {
    _activeJoinToken++;
    _activeHostToken++;
    _clearJoinTimers();
    _clearHostTimers();
    _stopHeartbeat();
    _peerRateMap.clear();
    _authorizedGuests.clear();
    _msgHandlers.length = 0;
    _discHandlers.length = 0;
    _onGuestJoinCb = null;
    _onGuestLeaveCb = null;

    _destroyPeerQuietly();
    _peerId = null;
    _isHost = false;
  }

  return {
    host, join, cancelJoin, send,
    onMessage, offMessage, setMessageHandler,
    onDisconnect, offDisconnect,
    isConnected, isHost, setIsHost, getMyId, getGuestCount,
    authorizeGuest, revokeGuestAuth, isGuestAuthorized, getAuthorizedPeers,
    kickGuest, destroy,
    setRelayOnly, isRelayOnly,
    getDiagnostics, clearDiagnostics
  };
})();
