/**
 * firebase.js — Firebase v10 (ES Module CDN) 초기화 및 글로벌 로비 관리
 * window.FirebaseLobby 전역 객체를 통해 app.js와 통신합니다.
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, signInAnonymously, onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getDatabase, ref, set, get, remove, update, push,
  onValue, off, serverTimestamp, onDisconnect as dbOnDisconnect
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';

const firebaseConfig = {
  apiKey: "AIzaSyBbDh0IsekvQ-HWtMq5gNYTWbg2vCfKlk4",
  authDomain: "acadeio.firebaseapp.com",
  projectId: "acadeio",
  storageBucket: "acadeio.firebasestorage.app",
  messagingSenderId: "842308981983",
  appId: "1:842308981983:web:707349072dac2d8324056a",
  measurementId: "G-7530Z1BKLJ",
  databaseURL: "https://acadeio-default-rtdb.firebaseio.com"
};

let _app, _db, _auth;
let _authUid = null;
let _authReadyPromise = null;
let _isConnected = false;
let _serverTimeOffsetMs = 0;

let _myRoomCode = null;
let _myRoomRef = null;
let _myRoomPayload = null;
let _roomHeartbeatInterval = null;

let _myUserPresenceRef = null;
let _myUserPresenceKey = null;
let _myUserPresencePayload = null;
let _presenceHeartbeatInterval = null;

let _lobbyListenerRef = null;
let _lobbyListenerUnsub = null;

function _serverNow() {
  return Date.now() + _serverTimeOffsetMs;
}

function _encodeFirebaseKey(str) {
  return encodeURIComponent(String(str || '').trim()).replace(/\./g, '%2E');
}

function _ensureAnonAuth() {
  if (_authUid) return Promise.resolve(_authUid);
  if (!_auth) return Promise.resolve(null);
  if (_authReadyPromise) return _authReadyPromise;

  _authReadyPromise = new Promise((resolve) => {
    let settled = false;
    const finish = (uid) => {
      if (settled) return;
      settled = true;
      _authUid = uid || null;
      resolve(_authUid);
    };
    const timeout = setTimeout(() => finish(_auth.currentUser ? _auth.currentUser.uid : null), 4000);
    const unsub = onAuthStateChanged(_auth, (user) => {
      if (user && user.uid) {
        clearTimeout(timeout);
        unsub();
        finish(user.uid);
      } else {
        signInAnonymously(_auth)
          .then((cred) => {
            clearTimeout(timeout);
            unsub();
            finish(cred && cred.user ? cred.user.uid : null);
          })
          .catch((err) => {
            clearTimeout(timeout);
            unsub();
            console.warn('[Firebase] 익명 로그인 실패 (콘솔에서 Anonymous 인증 활성화 필요):', err && err.code || err);
            finish(null);
          });
      }
    });
  });

  return _authReadyPromise;
}

async function _syncRoomRegistration() {
  if (!_db || !_myRoomRef || !_myRoomCode || !_myRoomPayload) return;
  const hostUid = await _ensureAnonAuth();
  if (!_myRoomRef || !_myRoomPayload) return;
  _myRoomPayload.hostUid = hostUid || _myRoomPayload.hostUid || null;
  const writeData = {
    ..._myRoomPayload,
    createdAt: typeof _myRoomPayload.createdAt === 'number' ? _myRoomPayload.createdAt : serverTimestamp(),
    lastSeen: serverTimestamp()
  };
  await dbOnDisconnect(_myRoomRef).remove();
  await set(_myRoomRef, writeData);
  if (typeof _myRoomPayload.createdAt !== 'number') {
    _myRoomPayload.createdAt = _serverNow();
  }
}

async function _syncUserPresenceRegistration() {
  if (!_db || !_myUserPresenceRef || !_myUserPresencePayload) return;
  const ownerUid = await _ensureAnonAuth();
  if (!_myUserPresenceRef || !_myUserPresencePayload) return;
  _myUserPresencePayload.ownerUid = ownerUid || _myUserPresencePayload.ownerUid || null;
  const writeData = {
    ..._myUserPresencePayload,
    lastSeen: serverTimestamp()
  };
  await dbOnDisconnect(_myUserPresenceRef).remove();
  await set(_myUserPresenceRef, writeData);
}

function _startRoomHeartbeat() {
  if (_roomHeartbeatInterval) clearInterval(_roomHeartbeatInterval);
  _roomHeartbeatInterval = setInterval(async () => {
    if (!_isConnected || !_db || !_myRoomRef || !_myRoomCode || !_myRoomPayload) return;
    try {
      const snap = await get(_myRoomRef);
      if (!snap.exists()) {
        await _syncRoomRegistration();
      } else {
        await update(_myRoomRef, { lastSeen: serverTimestamp() });
      }
    } catch (err) {
      console.warn('[Firebase] 방 하트비트 갱신 실패:', err);
    }
  }, 15000);
}

function _startPresenceHeartbeat() {
  if (_presenceHeartbeatInterval) clearInterval(_presenceHeartbeatInterval);
  _presenceHeartbeatInterval = setInterval(async () => {
    if (!_isConnected || !_db || !_myUserPresenceRef || !_myUserPresencePayload) return;
    try {
      const snap = await get(_myUserPresenceRef);
      if (!snap.exists()) {
        await _syncUserPresenceRegistration();
      } else {
        await update(_myUserPresenceRef, { lastSeen: serverTimestamp() });
      }
    } catch (err) {
      console.warn('[Firebase] 접속자 하트비트 갱신 실패:', err);
    }
  }, 15000);
}

try {
  _app  = initializeApp(firebaseConfig);
  _auth = getAuth(_app);
  _db   = getDatabase(_app);
  _ensureAnonAuth();

  // 서버 시간 오프셋 구독 (클라이언트 시계 오차 보정)
  onValue(ref(_db, '.info/serverTimeOffset'), (snap) => {
    const offset = snap.val();
    if (typeof offset === 'number' && Number.isFinite(offset)) {
      _serverTimeOffsetMs = offset;
    }
  });

  // 연결 상태 구독: 네트워크 재연결 시 방/접속자 전체 정보 및 onDisconnect 훅 재등록
  onValue(ref(_db, '.info/connected'), (snap) => {
    const connected = snap.val() === true;
    _isConnected = connected;
    if (!connected) return;
    if (_myRoomRef && _myRoomCode && _myRoomPayload) {
      _syncRoomRegistration().catch((err) => {
        console.warn('[Firebase] 재연결 방 복구 실패:', err);
      });
    }
    if (_myUserPresenceRef && _myUserPresencePayload) {
      _syncUserPresenceRegistration().catch((err) => {
        console.warn('[Firebase] 재연결 접속자 복구 실패:', err);
      });
    }
  });

  console.log('[Firebase] 초기화 완료 (익명 인증·재연결 복구·서버 시각 연동)');
} catch (e) {
  console.error('[Firebase] 초기화 실패:', e);
}

const FirebaseLobby = {
  getAuthUid() {
    return _authUid || (_auth && _auth.currentUser ? _auth.currentUser.uid : null);
  },

  getServerNow() {
    return _serverNow();
  },

  isConnected() {
    return _isConnected;
  },

  /**
   * 방 생성 — Firebase /rooms/{code} 에 방 정보 등록 + onDisconnect 자동 삭제 훅
   */
  async registerRoom(roomCode, hostName, peerId, maxPlayers, hostAvatarIcon, hostAvatarColor, isPrivate, hasPassword, hostNameColor, hostLevel, hostProfileCard, game, hostAvatarFrame) {
    if (!_db) return;
    const hostUid = await _ensureAnonAuth();
    _myRoomCode = roomCode;
    _myRoomRef  = ref(_db, `rooms/${roomCode}`);

    _myRoomPayload = {
      hostUid:         hostUid || null,
      hostPeerId:      peerId,
      hostName:        hostName,
      hostNameColor:   hostNameColor || null,
      hostAvatarIcon:  hostAvatarIcon || 'fa-solid fa-paw',
      hostAvatarColor: hostAvatarColor || '#38a169',
      hostAvatarFrame: hostAvatarFrame || 'default',
      hostLevel:       typeof hostLevel === 'number' ? hostLevel : 1,
      hostProfileCard: hostProfileCard || 'default',
      game:            game || 'gomoku',
      playerCount:     1,
      maxPlayers:      maxPlayers || 5,
      isPrivate:       !!isPrivate,
      hasPassword:     !!hasPassword,
      status:          'waiting',
      createdAt:       null
    };

    try {
      await _syncRoomRegistration();
      _startRoomHeartbeat();
      console.log('[Firebase] 방 등록 완료:', roomCode);
    } catch (err) {
      console.error('[Firebase] 방 등록 실패:', err);
    }
  },

  /**
   * 게임 종류 업데이트 (방장이 게임 변경 시)
   */
  async updateRoomGame(roomCode, game) {
    if (!_db) return;
    const code = roomCode || _myRoomCode;
    if (!code || !game) return;
    if (_myRoomPayload && code === _myRoomCode) {
      _myRoomPayload.game = game;
    }
    try {
      const roomRef = ref(_db, `rooms/${code}`);
      const roomSnap = await get(roomRef);
      if (!roomSnap.exists()) {
        if (code === _myRoomCode && _myRoomPayload) {
          await _syncRoomRegistration();
        }
        return;
      }
      await update(roomRef, { game: game, lastSeen: serverTimestamp() });
    } catch (err) {
      console.error('[Firebase] 게임 종류 업데이트 실패:', err);
    }
  },

  /**
   * 현재 인원 수 업데이트
   */
  async updatePlayerCount(roomCode, count) {
    if (!_db) return;
    const code = roomCode || _myRoomCode;
    if (!code) return;
    if (_myRoomPayload && code === _myRoomCode) {
      _myRoomPayload.playerCount = count;
    }
    try {
      const roomRef = ref(_db, `rooms/${code}`);
      const roomSnap = await get(roomRef);
      if (!roomSnap.exists()) return;
      await update(roomRef, { playerCount: count, lastSeen: serverTimestamp() });
    } catch (err) {
      console.error('[Firebase] 인원 수 업데이트 실패:', err);
    }
  },

  /**
   * 방 수동 삭제 (방장이 방 나가기 클릭 시)
   */
  async removeRoom(roomCode) {
    if (!_db) return;
    const code = roomCode || _myRoomCode;
    if (_roomHeartbeatInterval) {
      clearInterval(_roomHeartbeatInterval);
      _roomHeartbeatInterval = null;
    }
    const prevRef = _myRoomRef;
    _myRoomCode = null;
    _myRoomRef  = null;
    _myRoomPayload = null;
    if (!code) return;
    try {
      if (prevRef) {
        try { await dbOnDisconnect(prevRef).cancel(); } catch (err) { console.warn('[Firebase] removeRoom cancel warn:', err); }
      }
      await remove(ref(_db, `rooms/${code}`));
      console.log('[Firebase] 방 삭제 완료:', code);
    } catch (err) {
      console.error('[Firebase] 방 삭제 실패:', err);
    }
  },

  /**
   * 방장 위임 시 구 방장의 onDisconnect 자동 삭제 훅 안전하게 해제
   */
  async cancelRoomOnDisconnect(roomCode) {
    if (!_db) return;
    const code = roomCode || _myRoomCode;
    if (_roomHeartbeatInterval) {
      clearInterval(_roomHeartbeatInterval);
      _roomHeartbeatInterval = null;
    }
    const prevRef = _myRoomRef;
    _myRoomCode = null;
    _myRoomRef = null;
    _myRoomPayload = null;
    if (!code) return;
    try {
      if (prevRef) {
        await dbOnDisconnect(prevRef).cancel();
      }
      console.log('[Firebase] 구 방장 onDisconnect 훅 해제 완료:', code);
    } catch (err) {
      console.warn('[Firebase] cancelRoomOnDisconnect warn:', err);
    }
  },

  /**
   * 신규 방장이 Firebase 방 소유권 및 하트비트 인수
   */
  async claimRoomHost(roomCode, newHostData) {
    if (!_db || !roomCode) return;
    const hostUid = await _ensureAnonAuth();
    _myRoomCode = roomCode;
    _myRoomRef = ref(_db, `rooms/${roomCode}`);

    try {
      const roomSnap = await get(_myRoomRef);
      const existing = roomSnap.exists() ? (roomSnap.val() || {}) : {};
      _myRoomPayload = {
        hostUid:         hostUid || null,
        hostName:        newHostData.name || '방장',
        hostPeerId:      newHostData.peerId || null,
        hostNameColor:   newHostData.nameColor || null,
        hostAvatarIcon:  newHostData.avatarIcon || 'fa-solid fa-paw',
        hostAvatarColor: newHostData.avatarColor || '#38a169',
        hostLevel:       typeof newHostData.level === 'number' ? newHostData.level : 1,
        hostProfileCard: newHostData.profileCard || 'default',
        game:            existing.game || newHostData.game || 'gomoku',
        playerCount:     typeof existing.playerCount === 'number'
          ? existing.playerCount
          : (typeof newHostData.playerCount === 'number' ? newHostData.playerCount : 1),
        maxPlayers:      typeof existing.maxPlayers === 'number'
          ? existing.maxPlayers
          : (typeof newHostData.maxPlayers === 'number' ? newHostData.maxPlayers : 5),
        isPrivate:       typeof existing.isPrivate === 'boolean' ? existing.isPrivate : !!newHostData.isPrivate,
        hasPassword:     typeof existing.hasPassword === 'boolean' ? existing.hasPassword : !!newHostData.hasPassword,
        status:          existing.status || 'waiting',
        createdAt:       typeof existing.createdAt === 'number' ? existing.createdAt : null
      };

      await _syncRoomRegistration();
      _startRoomHeartbeat();

      console.log('[Firebase] 신규 방장 소유권 인수 완료:', roomCode, newHostData.name);
    } catch (err) {
      console.error('[Firebase] claimRoomHost 실패:', err);
    }
  },

  /**
   * 방장 위임 후 Firebase 방 정보 업데이트
   */
  async updateRoomHost(roomCode, newHostName, newHostPeerId) {
    if (!_db) return;
    const code = roomCode || _myRoomCode;
    if (!code) return;
    if (_myRoomPayload && code === _myRoomCode) {
      _myRoomPayload.hostName = newHostName;
      _myRoomPayload.hostPeerId = newHostPeerId;
    }
    try {
      const roomSnap = await get(ref(_db, `rooms/${code}`));
      if (!roomSnap.exists()) return;
      await update(ref(_db, `rooms/${code}`), {
        hostName:   newHostName,
        hostPeerId: newHostPeerId,
        lastSeen:   serverTimestamp()
      });
      console.log('[Firebase] 방장 정보 업데이트 완료');
    } catch (err) {
      console.error('[Firebase] 방장 정보 업데이트 실패:', err);
    }
  },

  /**
   * 방장의 프로필 정보 (프로필 카드, 레벨, 닉네임 색상 등) 실시간 업데이트 (허용 필드 화이트리스트 적용)
   */
  async updateRoomHostProfile(roomCode, hostData) {
    if (!_db) return;
    const code = String(roomCode || _myRoomCode || '').trim();
    if (!/^\d{4}$/.test(code) || !hostData || typeof hostData !== 'object') return;
    try {
      const safeUpdate = { lastSeen: serverTimestamp() };
      const cachePatch = {};
      if (typeof hostData.hostName === 'string') { safeUpdate.hostName = hostData.hostName.trim().slice(0, 12); cachePatch.hostName = safeUpdate.hostName; }
      if (typeof hostData.hostNameColor === 'string' || hostData.hostNameColor === null) { safeUpdate.hostNameColor = hostData.hostNameColor; cachePatch.hostNameColor = safeUpdate.hostNameColor; }
      if (typeof hostData.hostAvatarIcon === 'string') { safeUpdate.hostAvatarIcon = hostData.hostAvatarIcon.slice(0, 64); cachePatch.hostAvatarIcon = safeUpdate.hostAvatarIcon; }
      if (typeof hostData.hostAvatarColor === 'string') { safeUpdate.hostAvatarColor = hostData.hostAvatarColor.slice(0, 24); cachePatch.hostAvatarColor = safeUpdate.hostAvatarColor; }
      if (typeof hostData.hostLevel === 'number' && Number.isFinite(hostData.hostLevel)) {
        safeUpdate.hostLevel = Math.max(1, Math.min(9999, Math.floor(hostData.hostLevel)));
        cachePatch.hostLevel = safeUpdate.hostLevel;
      }
      if (typeof hostData.hostProfileCard === 'string') { safeUpdate.hostProfileCard = hostData.hostProfileCard.slice(0, 48); cachePatch.hostProfileCard = safeUpdate.hostProfileCard; }
      if (typeof hostData.hostAvatarFrame === 'string') { safeUpdate.hostAvatarFrame = hostData.hostAvatarFrame.slice(0, 48); cachePatch.hostAvatarFrame = safeUpdate.hostAvatarFrame; }
      if (typeof hostData.hostPeerId === 'string') { safeUpdate.hostPeerId = hostData.hostPeerId.slice(0, 64); cachePatch.hostPeerId = safeUpdate.hostPeerId; }
      if (_myRoomPayload && code === _myRoomCode) {
        Object.assign(_myRoomPayload, cachePatch);
      }
      const roomSnap = await get(ref(_db, `rooms/${code}`));
      if (!roomSnap.exists()) return;
      await update(ref(_db, `rooms/${code}`), safeUpdate);
      console.log('[Firebase] 방장 프로필 업데이트 완료');
    } catch (err) {
      console.error('[Firebase] 방장 프로필 업데이트 실패:', err);
    }
  },

  /**
   * 게임 시작/종료 시 status 업데이트
   */
  async updateRoomStatus(roomCode, status) {
    if (!_db) return;
    const code = roomCode || _myRoomCode;
    if (!code) return;
    if (_myRoomPayload && code === _myRoomCode) {
      _myRoomPayload.status = status;
    }
    try {
      const roomSnap = await get(ref(_db, `rooms/${code}`));
      if (!roomSnap.exists()) return;
      await update(ref(_db, `rooms/${code}`), { status, lastSeen: serverTimestamp() });
    } catch (err) {
      console.error('[Firebase] status 업데이트 실패:', err);
    }
  },

  /**
   * 로비 실시간 수신 시작 (onValue) — 해제 함수 반환
   */
  onLobbyUpdate(callback) {
    if (!_db || typeof callback !== 'function') return () => {};
    _lobbyListenerRef = ref(_db, 'rooms');
    const unsub = onValue(_lobbyListenerRef, (snapshot) => {
      const val = snapshot.val();
      if (!val || typeof val !== 'object') {
        callback(null);
        return;
      }
      const now = _serverNow();
      const validRooms = {};
      Object.keys(val).forEach(code => {
        const r = val[code];
        if (!r || typeof r !== 'object') return;
        // 1. 호스트 정보(Peer ID 또는 호스트 이름)가 누락된 빈/유령 방 제외
        if (!r.hostPeerId && !r.hostName) {
          return;
        }
        // 2. 서버 시각 기준으로 하트비트 만료 여부 판단 (클라이언트 시계 오차 무관)
        if (r.lastSeen && (now - r.lastSeen > 45000)) {
          return;
        }
        if (r.createdAt && (now - r.createdAt > 6 * 60 * 60 * 1000)) {
          return;
        }
        validRooms[code] = r;
      });
      callback(Object.keys(validRooms).length > 0 ? validRooms : null);
    }, (err) => {
      console.error('[Firebase] 로비 수신 오류:', err);
      callback(null);
    });
    _lobbyListenerUnsub = unsub;
    return () => {
      try { unsub(); } catch (err) { console.warn('[Firebase] onLobbyUpdate unsub warn:', err); }
      if (_lobbyListenerUnsub === unsub) {
        _lobbyListenerUnsub = null;
        _lobbyListenerRef = null;
      }
    };
  },

  /**
   * 로비 수신 해제
   */
  offLobbyUpdate() {
    if (typeof _lobbyListenerUnsub === 'function') {
      try { _lobbyListenerUnsub(); } catch (err) { console.warn('[Firebase] offLobbyUpdate warn:', err); }
      _lobbyListenerUnsub = null;
      _lobbyListenerRef = null;
      return;
    }
    if (!_db || !_lobbyListenerRef) return;
    off(_lobbyListenerRef);
    _lobbyListenerRef = null;
  },

  /**
   * 🌟 실시간 사이트 접속자 등록 (재연결 시 전체 정보·onDisconnect 자동 복구)
   */
  async registerOnlineUser(userPayload) {
    if (!_db) return;
    const ownerUid = await _ensureAnonAuth();
    let sessionKey = null;
    try {
      sessionKey = sessionStorage.getItem('gachi_presence_key');
      if (!sessionKey) {
        sessionKey = 'usr_' + Math.random().toString(36).substring(2, 10);
        sessionStorage.setItem('gachi_presence_key', sessionKey);
      }
    } catch (err) {
      console.warn('[Firebase] sessionStorage presenceKey warn:', err);
      sessionKey = 'usr_' + Math.random().toString(36).substring(2, 10);
    }

    _myUserPresenceKey = sessionKey;
    _myUserPresenceRef = ref(_db, `online_users/${sessionKey}`);
    _myUserPresencePayload = {
      ...userPayload,
      ownerUid: ownerUid || null,
      presenceKey: sessionKey
    };

    try {
      await _syncUserPresenceRegistration();
      _startPresenceHeartbeat();
    } catch (err) {
      console.warn('[Firebase] 접속자 등록 실패:', err);
    }
  },

  /**
   * 실시간 사이트 접속자 정보 업데이트 (닉네임/아바타/레벨/활동 상태 변경 시)
   */
  async updateOnlineUser(newPayload) {
    if (!_db || !_myUserPresenceRef) return;
    try {
      const ownerUid = await _ensureAnonAuth();
      _myUserPresencePayload = {
        ...(_myUserPresencePayload || {}),
        ...newPayload,
        ownerUid: ownerUid || null,
        presenceKey: _myUserPresenceKey
      };
      if (!_isConnected) return;
      await set(_myUserPresenceRef, {
        ..._myUserPresencePayload,
        lastSeen: serverTimestamp()
      });
    } catch (err) {
      console.warn('[Firebase] 접속자 정보 갱신 실패:', err);
    }
  },

  /**
   * 실시간 사이트 접속자 삭제 (로그아웃 시 기존 계정 즉시 제거)
   */
  async removeOnlineUser() {
    if (!_db) return;
    if (_presenceHeartbeatInterval) {
      clearInterval(_presenceHeartbeatInterval);
      _presenceHeartbeatInterval = null;
    }
    const prevRef = _myUserPresenceRef;
    _myUserPresenceRef = null;
    _myUserPresenceKey = null;
    _myUserPresencePayload = null;
    try {
      if (prevRef) {
        try { await dbOnDisconnect(prevRef).cancel(); } catch (err) { console.warn('[Firebase] removeOnlineUser cancel warn:', err); }
        await remove(prevRef);
      }
    } catch (err) {
      console.warn('[Firebase] removeOnlineUser warn:', err);
    }
    try {
      sessionStorage.removeItem('gachi_presence_key');
    } catch (err) {
      console.warn('[Firebase] sessionStorage remove warn:', err);
    }
  },

  /**
   * 실시간 사이트 접속자 목록 수신 (onValue) — 해제 함수 반환
   */
  onOnlineUsersUpdate(callback) {
    if (!_db || typeof callback !== 'function') return () => {};
    const usersRef = ref(_db, 'online_users');
    const unsub = onValue(usersRef, (snapshot) => {
      const val = snapshot.val();
      const users = [];
      if (val && typeof val === 'object') {
        const now = _serverNow();
        Object.keys(val).forEach(key => {
          const u = val[key];
          if (!u || typeof u !== 'object') return;
          // 이름 없는 빈 유령 접속자(lastSeen만 있는 노드 등) 제외
          if (!u.name) return;
          // 서버 시각 기준으로 35초 이상 무응답 세션 제외
          if (!u.lastSeen || (now - u.lastSeen < 35000)) {
            users.push({ ...u, presenceKey: u.presenceKey || key });
          }
        });
      }
      callback(users);
    }, (err) => {
      console.warn('[Firebase] 접속자 목록 수신 오류:', err);
      callback(null);
    });
    return () => {
      try { unsub(); } catch (err) { console.warn('[Firebase] onOnlineUsersUpdate unsub warn:', err); }
    };
  },

  /**
   * 접속자 목록 수동 즉시 새로고침
   */
  async refreshOnlineUsers() {
    if (!_db) return null;
    try {
      if (_isConnected && _myUserPresenceRef && _myUserPresencePayload) {
        await _syncUserPresenceRegistration();
      }
      const snapshot = await get(ref(_db, 'online_users'));
      const val = snapshot.val();
      const users = [];
      if (val && typeof val === 'object') {
        const now = _serverNow();
        Object.keys(val).forEach(key => {
          const u = val[key];
          if (!u || typeof u !== 'object' || !u.name) return;
          if (!u.lastSeen || (now - u.lastSeen < 35000)) {
            users.push({ ...u, presenceKey: u.presenceKey || key });
          }
        });
      }
      return users;
    } catch (err) {
      console.warn('[Firebase] 접속자 수동 갱신 오류:', err);
      return null;
    }
  },

  /**
   * 친구 방 초대 전송 (/room_invites/{targetNickname})
   */
  async sendRoomInvite(targetNickname, inviteData) {
    if (!_db || !targetNickname || !inviteData || typeof inviteData !== 'object') return false;
    const roomCode = String(inviteData.roomCode || '').trim();
    if (!/^\d{4}$/.test(roomCode)) return false;
    try {
      await _ensureAnonAuth();
      const cleanKey = _encodeFirebaseKey(String(targetNickname).trim().slice(0, 12));
      const targetRef = ref(_db, `room_invites/${cleanKey}`);
      const safeInvite = {
        roomCode,
        gameName: typeof inviteData.gameName === 'string' ? inviteData.gameName.slice(0, 32) : '',
        fromName: typeof inviteData.fromName === 'string' ? inviteData.fromName.slice(0, 12) : '',
        fromAvatarIcon: typeof inviteData.fromAvatarIcon === 'string' ? inviteData.fromAvatarIcon.slice(0, 64) : '',
        fromAvatarColor: typeof inviteData.fromAvatarColor === 'string' ? inviteData.fromAvatarColor.slice(0, 24) : '',
        fromLevel: (typeof inviteData.fromLevel === 'number' && Number.isFinite(inviteData.fromLevel))
          ? Math.max(1, Math.min(9999, Math.floor(inviteData.fromLevel)))
          : 1,
        fromProfileCard: typeof inviteData.fromProfileCard === 'string' ? inviteData.fromProfileCard.slice(0, 48) : 'default',
        fromAvatarFrame: typeof inviteData.fromAvatarFrame === 'string' ? inviteData.fromAvatarFrame.slice(0, 48) : 'default',
        fromNameColor: typeof inviteData.fromNameColor === 'string' ? inviteData.fromNameColor.slice(0, 32) : null,
        timestamp: serverTimestamp()
      };
      await set(targetRef, safeInvite);
      setTimeout(() => {
        remove(targetRef).catch((err) => { console.warn('[Firebase] 초대 자동정리 warn:', err); });
      }, 45000);
      return true;
    } catch (err) {
      console.warn('[Firebase] 방 초대 발송 실패:', err);
      return false;
    }
  },

  /**
   * 내 닉네임으로 오는 방 초대 수신 리스너 — 해제 함수 반환
   */
  onRoomInvite(myNickname, callback) {
    if (!_db || !myNickname || typeof callback !== 'function') return () => {};
    try {
      const cleanKey = _encodeFirebaseKey(myNickname);
      const myInviteRef = ref(_db, `room_invites/${cleanKey}`);
      const unsub = onValue(myInviteRef, (snapshot) => {
        const val = snapshot.val();
        if (val && typeof val === 'object' && val.roomCode) {
          const age = _serverNow() - (val.timestamp || 0);
          if (age < 45000) {
            callback(val);
            return;
          }
        }
        callback(null);
      });
      return () => {
        try { unsub(); } catch (err) { console.warn('[Firebase] onRoomInvite unsub warn:', err); }
      };
    } catch (err) {
      console.warn('[Firebase] 방 초대 리스너 등록 실패:', err);
      return () => {};
    }
  },

  /**
   * 수락/거절된 초대장 정리
   */
  async removeRoomInvite(myNickname) {
    if (!_db || !myNickname) return;
    try {
      const cleanKey = _encodeFirebaseKey(myNickname);
      await remove(ref(_db, `room_invites/${cleanKey}`));
    } catch (err) {
      console.warn('[Firebase] removeRoomInvite warn:', err);
    }
  },

  /**
   * ── 실시간 친구 신청 및 수락/거절 시스템 ──
   */
  async sendFriendRequest(targetKey, targetName, requestData) {
    if (!_db || !targetKey || !requestData) return false;
    try {
      await _ensureAnonAuth();
      const payload = { ...requestData, timestamp: serverTimestamp() };
      const cleanTargetKey = _encodeFirebaseKey(targetKey);
      const cleanFromKey = _encodeFirebaseKey(requestData.fromKey);
      await set(ref(_db, `friend_requests/${cleanTargetKey}/${cleanFromKey}`), payload);

      if (targetName) {
        const cleanName = _encodeFirebaseKey(targetName);
        await set(ref(_db, `friend_requests_by_name/${cleanName}/${cleanFromKey}`), payload);
      }
      return true;
    } catch (err) {
      console.warn('[Firebase] 친구 신청 전송 실패:', err);
      return false;
    }
  },

  /**
   * 친구 신청 수신 리스너 — 해제 함수 반환
   */
  onFriendRequests(myKey, myNickname, callback) {
    if (!_db || (!myKey && !myNickname) || typeof callback !== 'function') return () => {};
    const unsubs = [];
    try {
      const keyRequests = {};
      const nameRequests = {};

      const notifyMerged = () => {
        const merged = {};
        Object.values(keyRequests).forEach(r => { if (r && r.fromKey) merged[r.fromKey] = r; });
        Object.values(nameRequests).forEach(r => { if (r && r.fromKey) merged[r.fromKey] = r; });
        callback(Object.values(merged));
      };

      if (myKey) {
        const cleanKey = _encodeFirebaseKey(myKey);
        const unsubKey = onValue(ref(_db, `friend_requests/${cleanKey}`), (snapshot) => {
          const val = snapshot.val() || {};
          Object.keys(keyRequests).forEach(k => delete keyRequests[k]);
          Object.assign(keyRequests, val);
          notifyMerged();
        });
        unsubs.push(unsubKey);
      }

      if (myNickname) {
        const cleanName = _encodeFirebaseKey(myNickname);
        const unsubName = onValue(ref(_db, `friend_requests_by_name/${cleanName}`), (snapshot) => {
          const val = snapshot.val() || {};
          Object.keys(nameRequests).forEach(k => delete nameRequests[k]);
          Object.assign(nameRequests, val);
          notifyMerged();
        });
        unsubs.push(unsubName);
      }
    } catch (err) {
      console.warn('[Firebase] 친구 신청 리스너 등록 실패:', err);
    }
    return () => {
      unsubs.forEach(fn => {
        try { fn(); } catch (err) { console.warn('[Firebase] onFriendRequests unsub warn:', err); }
      });
    };
  },

  async removeFriendRequest(myKey, myNickname, fromKey) {
    if (!_db || !fromKey) return;
    try {
      const cleanFromKey = _encodeFirebaseKey(fromKey);
      if (myKey) {
        const cleanKey = _encodeFirebaseKey(myKey);
        await remove(ref(_db, `friend_requests/${cleanKey}/${cleanFromKey}`));
      }
      if (myNickname) {
        const cleanName = _encodeFirebaseKey(myNickname);
        await remove(ref(_db, `friend_requests_by_name/${cleanName}/${cleanFromKey}`));
      }
    } catch (err) {
      console.warn('[Firebase] removeFriendRequest warn:', err);
    }
  },

  async sendFriendAccept(targetKey, targetName, acceptData) {
    if (!_db || !targetKey || !acceptData) return false;
    try {
      await _ensureAnonAuth();
      const payload = { ...acceptData, timestamp: serverTimestamp() };
      const cleanTargetKey = _encodeFirebaseKey(targetKey);
      const cleanFromKey = _encodeFirebaseKey(acceptData.fromKey);
      await set(ref(_db, `friend_accepts/${cleanTargetKey}/${cleanFromKey}`), payload);

      if (targetName) {
        const cleanName = _encodeFirebaseKey(targetName);
        await set(ref(_db, `friend_accepts_by_name/${cleanName}/${cleanFromKey}`), payload);
      }
      return true;
    } catch (err) {
      console.warn('[Firebase] 친구 수락 알림 전송 실패:', err);
      return false;
    }
  },

  /**
   * 친구 수락 수신 리스너 — 해제 함수 반환
   */
  onFriendAccepts(myKey, myNickname, callback) {
    if (!_db || (!myKey && !myNickname) || typeof callback !== 'function') return () => {};
    const unsubs = [];
    try {
      if (myKey) {
        const cleanKey = _encodeFirebaseKey(myKey);
        const unsubKey = onValue(ref(_db, `friend_accepts/${cleanKey}`), (snapshot) => {
          const val = snapshot.val();
          if (val && typeof val === 'object') {
            Object.values(val).forEach(acc => {
              if (acc && acc.fromKey) callback(acc);
            });
          }
        });
        unsubs.push(unsubKey);
      }
      if (myNickname) {
        const cleanName = _encodeFirebaseKey(myNickname);
        const unsubName = onValue(ref(_db, `friend_accepts_by_name/${cleanName}`), (snapshot) => {
          const val = snapshot.val();
          if (val && typeof val === 'object') {
            Object.values(val).forEach(acc => {
              if (acc && acc.fromKey) callback(acc);
            });
          }
        });
        unsubs.push(unsubName);
      }
    } catch (err) {
      console.warn('[Firebase] 친구 수락 리스너 등록 실패:', err);
    }
    return () => {
      unsubs.forEach(fn => {
        try { fn(); } catch (err) { console.warn('[Firebase] onFriendAccepts unsub warn:', err); }
      });
    };
  },

  async removeFriendAccept(myKey, myNickname, fromKey) {
    if (!_db || !fromKey) return;
    try {
      const cleanFromKey = _encodeFirebaseKey(fromKey);
      if (myKey) {
        const cleanKey = _encodeFirebaseKey(myKey);
        await remove(ref(_db, `friend_accepts/${cleanKey}/${cleanFromKey}`));
      }
      if (myNickname) {
        const cleanName = _encodeFirebaseKey(myNickname);
        await remove(ref(_db, `friend_accepts_by_name/${cleanName}/${cleanFromKey}`));
      }
    } catch (err) {
      console.warn('[Firebase] removeFriendAccept warn:', err);
    }
  },

  async cancelFriendRequest(targetKey, targetName, myKey) {
    if (!_db || !myKey) return;
    try {
      const cleanMyKey = _encodeFirebaseKey(myKey);
      if (targetKey) {
        const cleanTargetKey = _encodeFirebaseKey(targetKey);
        await remove(ref(_db, `friend_requests/${cleanTargetKey}/${cleanMyKey}`));
      }
      if (targetName) {
        const cleanName = _encodeFirebaseKey(targetName);
        await remove(ref(_db, `friend_requests_by_name/${cleanName}/${cleanMyKey}`));
      }
    } catch (err) {
      console.warn('[Firebase] cancelFriendRequest warn:', err);
    }
  },

  async sendFriendRemoval(targetKey, targetName, removalData) {
    if (!_db || (!targetKey && !targetName) || !removalData) return false;
    try {
      await _ensureAnonAuth();
      const payload = { ...removalData, timestamp: serverTimestamp() };
      const cleanFromKey = _encodeFirebaseKey(removalData.fromKey);
      if (targetKey) {
        const cleanTargetKey = _encodeFirebaseKey(targetKey);
        await set(ref(_db, `friend_removals/${cleanTargetKey}/${cleanFromKey}`), payload);
      }
      if (targetName) {
        const cleanName = _encodeFirebaseKey(targetName);
        await set(ref(_db, `friend_removals_by_name/${cleanName}/${cleanFromKey}`), payload);
      }
      return true;
    } catch (err) {
      console.warn('[Firebase] 친구 삭제 알림 전송 실패:', err);
      return false;
    }
  },

  /**
   * 친구 삭제 수신 리스너 — 해제 함수 반환
   */
  onFriendRemovals(myKey, myNickname, callback) {
    if (!_db || (!myKey && !myNickname) || typeof callback !== 'function') return () => {};
    const unsubs = [];
    try {
      if (myKey) {
        const cleanKey = _encodeFirebaseKey(myKey);
        const unsubKey = onValue(ref(_db, `friend_removals/${cleanKey}`), (snapshot) => {
          const val = snapshot.val();
          if (val && typeof val === 'object') {
            Object.values(val).forEach(rem => {
              if (rem && rem.fromKey) callback(rem);
            });
          }
        });
        unsubs.push(unsubKey);
      }
      if (myNickname) {
        const cleanName = _encodeFirebaseKey(myNickname);
        const unsubName = onValue(ref(_db, `friend_removals_by_name/${cleanName}`), (snapshot) => {
          const val = snapshot.val();
          if (val && typeof val === 'object') {
            Object.values(val).forEach(rem => {
              if (rem && rem.fromKey) callback(rem);
            });
          }
        });
        unsubs.push(unsubName);
      }
    } catch (err) {
      console.warn('[Firebase] 친구 삭제 리스너 등록 실패:', err);
    }
    return () => {
      unsubs.forEach(fn => {
        try { fn(); } catch (err) { console.warn('[Firebase] onFriendRemovals unsub warn:', err); }
      });
    };
  },

  async removeFriendRemoval(myKey, myNickname, fromKey) {
    if (!_db || !fromKey) return;
    try {
      const cleanFromKey = _encodeFirebaseKey(fromKey);
      if (myKey) {
        const cleanKey = _encodeFirebaseKey(myKey);
        await remove(ref(_db, `friend_removals/${cleanKey}/${cleanFromKey}`));
      }
      if (myNickname) {
        const cleanName = _encodeFirebaseKey(myNickname);
        await remove(ref(_db, `friend_removals_by_name/${cleanName}/${cleanFromKey}`));
      }
    } catch (err) {
      console.warn('[Firebase] removeFriendRemoval warn:', err);
    }
  },

  /**
   * 버그 문의 및 피드백 접수 — Firebase /bug_reports/{id} 실시간 저장
   * 실패 시 성공으로 위장하지 않고 { success: false, error } 를 반환합니다.
   */
  async submitBugReport(reportData) {
    const safeMobile = typeof navigator !== 'undefined' && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent || '')
      ? 'mobile'
      : 'desktop';
    const currentVer = (typeof document !== 'undefined' && document.querySelector('.version-pill'))
      ? document.querySelector('.version-pill').textContent.trim().replace(/^v/i, '')
      : '5.9.0';
    const payload = {
      userNickname: String((reportData && reportData.userNickname) || '익명').slice(0, 12),
      type: (reportData && reportData.type === 'suggest') ? 'suggest' : 'bug',
      game: String((reportData && reportData.game) || 'all').slice(0, 32),
      title: String((reportData && reportData.title) || '').slice(0, 80),
      content: String((reportData && reportData.content) || '').slice(0, 500),
      deviceInfo: safeMobile,
      createdAt: serverTimestamp(),
      version: currentVer || '5.9.0',
      status: 'open'
    };

    if (!_db) {
      return { success: false, error: '서버에 연결되지 않았어요. 잠시 후 다시 보내 주세요.' };
    }

    try {
      await _ensureAnonAuth();
      const reportsRef = ref(_db, 'bug_reports');
      const newRef = push(reportsRef);
      payload.id = newRef.key;

      // ⏱️ Firebase 네트워크 멈춤/무한 대기 방어: 5초 타임아웃
      const savePromise = set(newRef, payload);
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('TIMEOUT')), 5000)
      );

      await Promise.race([savePromise, timeoutPromise]);
      console.log('[Firebase] 버그 문의 등록 완료:', newRef.key);
      return { success: true, id: newRef.key };
    } catch (e) {
      console.warn('[Firebase] submitBugReport 전송 실패:', e);
      const errMsg = (e && e.message === 'TIMEOUT')
        ? '서버 응답이 지연되고 있어요. 네트워크를 확인한 뒤 다시 보내 주세요.'
        : '문의를 전송하지 못했어요. 네트워크를 확인한 뒤 다시 보내 주세요.';
      return { success: false, error: errMsg };
    }
  },

  isReady() {
    return !!_db;
  }
};

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    if (_roomHeartbeatInterval) {
      clearInterval(_roomHeartbeatInterval);
      _roomHeartbeatInterval = null;
    }
    if (_presenceHeartbeatInterval) {
      clearInterval(_presenceHeartbeatInterval);
      _presenceHeartbeatInterval = null;
    }
    if (_db && _myRoomRef) {
      remove(_myRoomRef).catch((err) => { console.warn('[Firebase] beforeunload room remove warn:', err); });
    }
    if (_db && _myUserPresenceRef) {
      remove(_myUserPresenceRef).catch((err) => { console.warn('[Firebase] beforeunload presence remove warn:', err); });
    }
  });
}

window.FirebaseLobby = FirebaseLobby;

// app.js가 준비를 기다릴 수 있도록 커스텀 이벤트 발행
window.dispatchEvent(new CustomEvent('firebase-ready'));
