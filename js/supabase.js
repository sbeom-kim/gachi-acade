/**
 * supabase.js - Supabase 클라이언트 & 인증/프로필 관리 모듈
 */
const AppSupabase = (() => {
  'use strict';

  let _client = null;
  let _currentUser = null;
  let _authListeners = [];

  // 프로필 저장 직렬화 및 변경 병합 큐 (동시 저장 레이스·코인 되돌림 방지)
  let _saveQueue = {
    userId: null,
    inFlight: false,
    scheduled: false,
    pendingPatch: null,
    pendingResolvers: [],
    activePromise: null
  };

  function _cancelPendingSaves(reason = '저장이 취소되었어요.') {
    const resolvers = _saveQueue.pendingResolvers;
    _saveQueue.pendingResolvers = [];
    _saveQueue.pendingPatch = null;
    _saveQueue.scheduled = false;
    _saveQueue.userId = null;
    resolvers.forEach((resolve) => resolve({ success: false, error: reason }));
  }

  function _parseJsonSafe(val, fallback, label) {
    if (typeof val !== 'string') return fallback;
    try {
      return JSON.parse(val);
    } catch (err) {
      console.warn(`[Supabase] ${label} JSON 파싱 실패:`, err);
      return fallback;
    }
  }

  function _parseStringArray(val, label) {
    if (Array.isArray(val)) return val.slice();
    if (typeof val === 'string') {
      const parsed = _parseJsonSafe(val, [], label);
      return Array.isArray(parsed) ? parsed : [];
    }
    return [];
  }

  function _hasOwnVal(obj, key) {
    return !!(obj && Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined && obj[key] !== null);
  }

  function _mergeLegacyArray(tableHasCol, tableArr, metaArr, defaultList) {
    const base = tableHasCol ? tableArr.slice() : defaultList.slice();
    let migrated = !tableHasCol && metaArr.length > 0;
    metaArr.forEach((item) => {
      if (item !== undefined && item !== null && !base.includes(item)) {
        base.push(item);
        migrated = true;
      }
    });
    return { values: base, migrated };
  }

  /**
   * Supabase 설정이 완료되었는지 확인
   */
  function isConfigured() {
    const cfg = window.SUPABASE_CONFIG;
    if (!cfg) return false;
    const hasUrl = typeof cfg.url === 'string' && cfg.url.trim().startsWith('https://');
    const hasKey = typeof cfg.anonKey === 'string' && cfg.anonKey.trim().length > 20;
    return hasUrl && hasKey;
  }

  /**
   * Supabase 클라이언트 초기화 및 반환
   */
  function getClient() {
    if (_client) return _client;
    if (!isConfigured()) return null;

    if (typeof window.supabase === 'undefined' || typeof window.supabase.createClient !== 'function') {
      console.warn('[Supabase] Supabase JS SDK가 로드되지 않았습니다.');
      return null;
    }

    try {
      _client = window.supabase.createClient(
        window.SUPABASE_CONFIG.url.trim(),
        window.SUPABASE_CONFIG.anonKey.trim()
      );
      return _client;
    } catch (err) {
      console.error('[Supabase] 클라이언트 초기화 실패:', err);
      return null;
    }
  }

  /**
   * 앱 시작 시 세션 자동 복원 및 리스너 등록
   */
  async function init() {
    const client = getClient();
    if (!client) return null;

    try {
      const { data: { session } } = await client.auth.getSession();
      _currentUser = session ? session.user : null;

      client.auth.onAuthStateChange((event, session) => {
        _currentUser = session ? session.user : null;
        _authListeners.forEach(fn => {
          try { fn(event, session, _currentUser); } catch (e) { console.error(e); }
        });
      });

      return _currentUser;
    } catch (err) {
      console.error('[Supabase] 세션 확인 에러:', err);
      return null;
    }
  }

  /**
   * 인증 상태 변경 리스너 등록
   */
  function onAuthStateChange(callback) {
    if (typeof callback === 'function') {
      _authListeners.push(callback);
    }
  }

  /**
   * 현재 로그인된 사용자 정보 반환
   */
  function getCurrentUser() {
    return _currentUser;
  }

  /**
   * 회원가입
   */
  async function signUp(email, password, nickname = '플레이어', avatarIcon = 'fa-solid fa-dog', avatarColor = '#38a169') {
    const client = getClient();
    if (!client) {
      return { success: false, error: 'Supabase 설정(URL/키)이 완료되지 않았습니다. js/supabase-config.js를 확인해주세요.' };
    }

    try {
      const { data, error } = await client.auth.signUp({
        email: email.trim(),
        password: password,
        options: {
          data: {
            nickname: nickname.trim().slice(0, 8),
            avatar_icon: avatarIcon,
            avatar_color: avatarColor
          }
        }
      });

      if (error) {
        return { success: false, error: error.message };
      }

      const user = data.user;
      if (user) {
        // profiles 테이블에 공개 가능한 프로필 정보만 동기화 저장 시도 (email 등 PII 미저장)
        const saveRes = await saveProfile(user.id, {
          nickname: nickname.trim().slice(0, 8),
          avatar_icon: avatarIcon,
          avatar_color: avatarColor
        });
        if (!saveRes || !saveRes.success) {
          console.warn('[Supabase] signUp 초기 프로필 저장 건너뜀/실패:', saveRes && saveRes.error);
        }
      }

      return {
        success: true,
        user: user,
        session: data.session,
        needsEmailConfirmation: !data.session && !!user
      };
    } catch (err) {
      return { success: false, error: err.message || '회원가입 처리 중 오류가 발생했습니다.' };
    }
  }

  /**
   * 로그인
   */
  async function signIn(email, password) {
    const client = getClient();
    if (!client) {
      return { success: false, error: 'Supabase 설정(URL/키)이 완료되지 않았습니다. js/supabase-config.js를 확인해주세요.' };
    }

    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: email.trim(),
        password: password
      });

      if (error) {
        return { success: false, error: error.message };
      }

      _currentUser = data.user;
      return {
        success: true,
        user: data.user,
        session: data.session
      };
    } catch (err) {
      return { success: false, error: err.message || '로그인 처리 중 오류가 발생했습니다.' };
    }
  }

  /**
   * 로그아웃
   */
  async function signOut() {
    const client = getClient();
    _cancelPendingSaves('로그아웃되어 저장이 취소되었어요.');
    _currentUser = null;
    if (_presenceChannel) {
      try { await _presenceChannel.untrack(); } catch (err) { console.warn('[Supabase] presence untrack 경고:', err); }
    }
    if (!client) return { success: true };

    try {
      try {
        await client.auth.signOut({ scope: 'local' });
      } catch (_) {
        await client.auth.signOut();
      }
    } catch (err) {
      console.warn('[Supabase] signOut error:', err);
    } finally {
      // 로컬 스토리지의 Supabase 토큰 수동 정리 (확실한 로그아웃 보장)
      try {
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (k && k.startsWith('sb-') && k.endsWith('-auth-token')) {
            localStorage.removeItem(k);
          }
        }
      } catch (_) {}
    }
    return { success: true };
  }

/**
   * OAuth 간편 로그인 (Google, Kakao, Naver 등)
   */
  async function signInWithOAuth(provider) {
    const client = getClient();
    if (!client) {
      return { success: false, error: 'Supabase가 설정되지 않았습니다.' };
    }
    try {
      const redirectUrl = window.location.origin + window.location.pathname;
      const targetProvider = provider.toLowerCase() === 'naver' ? 'custom:naver' : provider.toLowerCase();

      // OAuth 옵션 설정
      const oauthOptions = {
        redirectTo: redirectUrl
      };

      // 카카오 로그인 시 account_email 스코프를 제외하고 닉네임/프로필만 요청
      if (targetProvider === 'kakao') {
        oauthOptions.scopes = 'profile_nickname profile_image';
      }

      const { data, error } = await client.auth.signInWithOAuth({
        provider: targetProvider,
        options: oauthOptions
      });
      if (error) throw error;
      return { success: true, data };
    } catch (err) {
      console.warn(`[Supabase] ${provider} OAuth 로그인 오류:`, err);
      return { success: false, error: err.message || `${provider} 로그인 중 오류가 발생했습니다.` };
    }
  }

  /**
   * 클라우드 프로필 로드 (profiles 테이블을 단일 진실 원천으로 사용, 미이관 레거시 user_metadata는 1회 이관 패치 반환)
   */
  async function loadProfile(userId) {
    const client = getClient();
    if (!client || !userId) return null;

    try {
      // 1. profiles 테이블 조회 (email 등 민감 컬럼 제외하고 명시적 공개/프로필 컬럼만 조회)
      let tableData = null;
      try {
        const { data, error } = await client
          .from('profiles')
          .select('id, nickname, avatar_icon, avatar_color, name_color, purchased_name_colors, profile_card, purchased_profile_cards, chat_bubble, purchased_chat_bubbles, avatar_frame, purchased_avatar_frames, victory_effect, purchased_victory_effects, stats, coins, level, exp')
          .eq('id', userId)
          .maybeSingle();
        if (error) {
          console.warn('[Supabase] profiles 테이블 조회 오류:', error.message);
        } else if (data) {
          tableData = data;
        }
      } catch (e) {
        console.warn('[Supabase] profiles 테이블 조회 예외:', e);
      }

      // 2. 레거시 user_metadata 확인 (이미 메모리에 세션 유저가 있으면 추가 네트워크 요청 생략)
      let meta = (_currentUser && _currentUser.id === userId) ? _currentUser.user_metadata : null;
      if (!meta) {
        try {
          const { data: authData } = await client.auth.getUser();
          if (authData && authData.user && authData.user.id === userId) {
            meta = authData.user.user_metadata;
            _currentUser = authData.user;
          }
        } catch (authErr) {
          console.warn('[Supabase] auth.getUser 조회 경고:', authErr);
        }
      }
      meta = meta || {};

      const migrationPatch = {};
      const oAuthName = meta.full_name || meta.name || meta.nickname || null;

      // 3. stats 안전 파싱 (profiles 우선, 미존재 시 레거시 user_metadata에서 1회 이관)
      const tableHasStats = _hasOwnVal(tableData, 'stats');
      let rawStats = tableHasStats ? tableData.stats : (_hasOwnVal(meta, 'stats') ? meta.stats : null);
      if (typeof rawStats === 'string') {
        rawStats = _parseJsonSafe(rawStats, null, 'stats');
      }
      if (!tableHasStats && rawStats && typeof rawStats === 'object') {
        migrationPatch.stats = rawStats;
      }

      const nickname = _hasOwnVal(tableData, 'nickname')
        ? tableData.nickname
        : (_hasOwnVal(meta, 'nickname') ? meta.nickname : (oAuthName ? String(oAuthName).slice(0, 8) : null));
      if (!_hasOwnVal(tableData, 'nickname') && nickname) {
        migrationPatch.nickname = nickname;
      }

      const avatarIcon = _hasOwnVal(tableData, 'avatar_icon')
        ? tableData.avatar_icon
        : (_hasOwnVal(meta, 'avatar_icon') ? meta.avatar_icon : null);
      if (!_hasOwnVal(tableData, 'avatar_icon') && avatarIcon) {
        migrationPatch.avatarIcon = avatarIcon;
      }

      const avatarColor = _hasOwnVal(tableData, 'avatar_color')
        ? tableData.avatar_color
        : (_hasOwnVal(meta, 'avatar_color') ? meta.avatar_color : null);
      if (!_hasOwnVal(tableData, 'avatar_color') && avatarColor) {
        migrationPatch.avatarColor = avatarColor;
      }

      const nameColor = _hasOwnVal(tableData, 'name_color')
        ? tableData.name_color
        : (_hasOwnVal(meta, 'name_color') ? meta.name_color : null);
      if (!_hasOwnVal(tableData, 'name_color') && nameColor) {
        migrationPatch.nameColor = nameColor;
      }

      const nameColorsMerged = _mergeLegacyArray(
        _hasOwnVal(tableData, 'purchased_name_colors'),
        _parseStringArray(tableData && tableData.purchased_name_colors, 'purchased_name_colors'),
        _parseStringArray(meta.purchased_name_colors, 'meta.purchased_name_colors'),
        []
      );
      const purchasedNameColors = nameColorsMerged.values;
      if (nameColorsMerged.migrated) {
        migrationPatch.purchasedNameColors = purchasedNameColors;
      }

      const profileCard = _hasOwnVal(tableData, 'profile_card')
        ? tableData.profile_card
        : (_hasOwnVal(meta, 'profile_card') ? meta.profile_card : 'default');
      if (!_hasOwnVal(tableData, 'profile_card') && _hasOwnVal(meta, 'profile_card')) {
        migrationPatch.profileCard = profileCard;
      }

      const cardsMerged = _mergeLegacyArray(
        _hasOwnVal(tableData, 'purchased_profile_cards'),
        _parseStringArray(tableData && tableData.purchased_profile_cards, 'purchased_profile_cards'),
        _parseStringArray(meta.purchased_profile_cards, 'meta.purchased_profile_cards'),
        ['default']
      );
      const purchasedProfileCards = cardsMerged.values;
      if (cardsMerged.migrated) {
        migrationPatch.purchasedProfileCards = purchasedProfileCards;
      }

      const chatBubble = _hasOwnVal(tableData, 'chat_bubble')
        ? tableData.chat_bubble
        : (_hasOwnVal(meta, 'chat_bubble') ? meta.chat_bubble : 'default');
      if (!_hasOwnVal(tableData, 'chat_bubble') && _hasOwnVal(meta, 'chat_bubble')) {
        migrationPatch.chatBubble = chatBubble;
      }

      const bubblesMerged = _mergeLegacyArray(
        _hasOwnVal(tableData, 'purchased_chat_bubbles'),
        _parseStringArray(tableData && tableData.purchased_chat_bubbles, 'purchased_chat_bubbles'),
        _parseStringArray(meta.purchased_chat_bubbles, 'meta.purchased_chat_bubbles'),
        ['default']
      );
      const purchasedChatBubbles = bubblesMerged.values;
      if (bubblesMerged.migrated) {
        migrationPatch.purchasedChatBubbles = purchasedChatBubbles;
      }

      const avatarFrame = _hasOwnVal(tableData, 'avatar_frame')
        ? tableData.avatar_frame
        : (_hasOwnVal(meta, 'avatar_frame') ? meta.avatar_frame : 'default');
      if (!_hasOwnVal(tableData, 'avatar_frame') && _hasOwnVal(meta, 'avatar_frame')) {
        migrationPatch.avatarFrame = avatarFrame;
      }

      const framesMerged = _mergeLegacyArray(
        _hasOwnVal(tableData, 'purchased_avatar_frames'),
        _parseStringArray(tableData && tableData.purchased_avatar_frames, 'purchased_avatar_frames'),
        _parseStringArray(meta.purchased_avatar_frames, 'meta.purchased_avatar_frames'),
        ['default']
      );
      const purchasedAvatarFrames = framesMerged.values;
      if (framesMerged.migrated) {
        migrationPatch.purchasedAvatarFrames = purchasedAvatarFrames;
      }

      const victoryEffect = _hasOwnVal(tableData, 'victory_effect')
        ? tableData.victory_effect
        : (_hasOwnVal(meta, 'victory_effect') ? meta.victory_effect : 'default');
      if (!_hasOwnVal(tableData, 'victory_effect') && _hasOwnVal(meta, 'victory_effect')) {
        migrationPatch.victoryEffect = victoryEffect;
      }

      const effectsMerged = _mergeLegacyArray(
        _hasOwnVal(tableData, 'purchased_victory_effects'),
        _parseStringArray(tableData && tableData.purchased_victory_effects, 'purchased_victory_effects'),
        _parseStringArray(meta.purchased_victory_effects, 'meta.purchased_victory_effects'),
        ['default']
      );
      const purchasedVictoryEffects = effectsMerged.values;
      if (effectsMerged.migrated) {
        migrationPatch.purchasedVictoryEffects = purchasedVictoryEffects;
      }

      const tableCoinsNum = _hasOwnVal(tableData, 'coins') ? Number(tableData.coins) : NaN;
      const metaCoinsNum = _hasOwnVal(meta, 'coins') ? Number(meta.coins) : NaN;
      const coins = Number.isFinite(tableCoinsNum)
        ? tableCoinsNum
        : (Number.isFinite(metaCoinsNum) ? metaCoinsNum : 0);
      if (!Number.isFinite(tableCoinsNum) && Number.isFinite(metaCoinsNum)) {
        migrationPatch.coins = coins;
      }

      const tableLevelNum = _hasOwnVal(tableData, 'level') ? Number(tableData.level) : NaN;
      const metaLevelNum = _hasOwnVal(meta, 'level') ? Number(meta.level) : NaN;
      const level = (Number.isFinite(tableLevelNum) && tableLevelNum >= 1)
        ? tableLevelNum
        : ((Number.isFinite(metaLevelNum) && metaLevelNum >= 1) ? metaLevelNum : 1);
      if (!(Number.isFinite(tableLevelNum) && tableLevelNum >= 1) && Number.isFinite(metaLevelNum) && metaLevelNum >= 1) {
        migrationPatch.level = level;
      }

      const tableExpNum = _hasOwnVal(tableData, 'exp') ? Number(tableData.exp) : NaN;
      const metaExpNum = _hasOwnVal(meta, 'exp') ? Number(meta.exp) : NaN;
      const exp = (Number.isFinite(tableExpNum) && tableExpNum >= 0)
        ? tableExpNum
        : ((Number.isFinite(metaExpNum) && metaExpNum >= 0) ? metaExpNum : 0);
      if (!(Number.isFinite(tableExpNum) && tableExpNum >= 0) && Number.isFinite(metaExpNum) && metaExpNum >= 0) {
        migrationPatch.exp = exp;
      }

      if (tableData || Object.keys(meta).length > 0) {
        const hasMigration = Object.keys(migrationPatch).length > 0;
        return {
          nickname,
          avatarIcon,
          avatarColor,
          nameColor,
          purchasedNameColors,
          profileCard,
          purchasedProfileCards,
          chatBubble,
          purchasedChatBubbles,
          avatarFrame,
          purchasedAvatarFrames,
          victoryEffect,
          purchasedVictoryEffects,
          stats: rawStats,
          coins,
          level,
          exp,
          _hasTableRow: !!tableData,
          _migrationPatch: hasMigration ? migrationPatch : null
        };
      }

      return null;
    } catch (err) {
      console.warn('[Supabase] 프로필 로드 경고:', err);
      return null;
    }
  }

  function _buildProfilePatch(profileData) {
    const patch = {};
    if (profileData.nickname) patch.nickname = profileData.nickname;
    if (profileData.avatarIcon || profileData.avatar_icon) {
      patch.avatar_icon = profileData.avatarIcon || profileData.avatar_icon;
    }
    if (profileData.avatarColor || profileData.avatar_color) {
      patch.avatar_color = profileData.avatarColor || profileData.avatar_color;
    }
    if (profileData.nameColor !== undefined || profileData.name_color !== undefined) {
      patch.name_color = profileData.nameColor !== undefined ? profileData.nameColor : profileData.name_color;
    }
    if (profileData.purchasedNameColors !== undefined || profileData.purchased_name_colors !== undefined) {
      patch.purchased_name_colors = profileData.purchasedNameColors !== undefined ? profileData.purchasedNameColors : profileData.purchased_name_colors;
    }
    if (profileData.profileCard !== undefined || profileData.profile_card !== undefined) {
      patch.profile_card = profileData.profileCard !== undefined ? profileData.profileCard : profileData.profile_card;
    }
    if (profileData.purchasedProfileCards !== undefined || profileData.purchased_profile_cards !== undefined) {
      patch.purchased_profile_cards = profileData.purchasedProfileCards !== undefined ? profileData.purchasedProfileCards : profileData.purchased_profile_cards;
    }
    if (profileData.chatBubble !== undefined || profileData.chat_bubble !== undefined) {
      patch.chat_bubble = profileData.chatBubble !== undefined ? profileData.chatBubble : profileData.chat_bubble;
    }
    if (profileData.purchasedChatBubbles !== undefined || profileData.purchased_chat_bubbles !== undefined) {
      patch.purchased_chat_bubbles = profileData.purchasedChatBubbles !== undefined ? profileData.purchasedChatBubbles : profileData.purchased_chat_bubbles;
    }
    if (profileData.avatarFrame !== undefined || profileData.avatar_frame !== undefined) {
      patch.avatar_frame = profileData.avatarFrame !== undefined ? profileData.avatarFrame : profileData.avatar_frame;
    }
    if (profileData.purchasedAvatarFrames !== undefined || profileData.purchased_avatar_frames !== undefined) {
      patch.purchased_avatar_frames = profileData.purchasedAvatarFrames !== undefined ? profileData.purchasedAvatarFrames : profileData.purchased_avatar_frames;
    }
    if (profileData.victoryEffect !== undefined || profileData.victory_effect !== undefined) {
      patch.victory_effect = profileData.victoryEffect !== undefined ? profileData.victoryEffect : profileData.victory_effect;
    }
    if (profileData.purchasedVictoryEffects !== undefined || profileData.purchased_victory_effects !== undefined) {
      patch.purchased_victory_effects = profileData.purchasedVictoryEffects !== undefined ? profileData.purchasedVictoryEffects : profileData.purchased_victory_effects;
    }
    if (profileData.stats !== undefined) patch.stats = profileData.stats;
    if (profileData.coins !== undefined && Number.isFinite(Number(profileData.coins))) {
      patch.coins = Math.max(0, Math.min(10000000, Math.floor(Number(profileData.coins))));
    }
    if (profileData.level !== undefined && Number.isFinite(Number(profileData.level))) {
      patch.level = Math.max(1, Math.min(9999, Math.floor(Number(profileData.level))));
    }
    if (profileData.exp !== undefined && Number.isFinite(Number(profileData.exp))) {
      patch.exp = Math.max(0, Math.min(100000000, Math.floor(Number(profileData.exp))));
    }
    return patch;
  }

  async function _drainSaveQueue() {
    if (_saveQueue.inFlight) return;
    _saveQueue.inFlight = true;

    try {
      while (_saveQueue.pendingPatch && _saveQueue.userId) {
        const targetUserId = _saveQueue.userId;
        const batchPatch = _saveQueue.pendingPatch;
        const resolvers = _saveQueue.pendingResolvers;
        _saveQueue.pendingPatch = null;
        _saveQueue.pendingResolvers = [];

        const client = getClient();
        if (!client) {
          const fail = { success: false, error: 'Supabase 클라이언트가 준비되지 않았어요.' };
          resolvers.forEach((resolve) => resolve(fail));
          continue;
        }

        const currentUid = _currentUser && _currentUser.id;
        if (currentUid && String(currentUid) !== String(targetUserId)) {
          const fail = { success: false, error: '현재 로그인 계정과 저장 대상이 일치하지 않아요.' };
          resolvers.forEach((resolve) => resolve(fail));
          continue;
        }

        const payload = {
          id: targetUserId,
          ...batchPatch,
          updated_at: new Date().toISOString()
        };

        let result;
        try {
          // profiles 테이블 단일 저장 (user_metadata 중복 기록·USER_UPDATED 무한 루프 차단)
          const { error } = await client
            .from('profiles')
            .upsert(payload, { onConflict: 'id' });

          if (error) {
            console.warn('[Supabase] profiles 테이블 저장 실패:', error.message);
            result = { success: false, error: error.message || '프로필 테이블 저장에 실패했어요.' };
          } else {
            result = { success: true };
          }
        } catch (err) {
          console.warn('[Supabase] 프로필 저장 에러:', err);
          result = { success: false, error: (err && err.message) || '프로필 저장 중 오류가 발생했어요.' };
        }

        resolvers.forEach((resolve) => resolve(result));
      }
    } finally {
      _saveQueue.inFlight = false;
      _saveQueue.activePromise = null;
      if (!_saveQueue.pendingPatch) {
        _saveQueue.userId = null;
      }
    }
  }

  async function _waitForSaveQueueIdle() {
    while (_saveQueue.scheduled || _saveQueue.inFlight) {
      if (_saveQueue.activePromise) {
        await _saveQueue.activePromise;
      } else {
        await Promise.resolve();
      }
    }
  }

  /**
   * 클라우드 프로필 부분 저장 (직렬화·병합 큐, 실패 시 { success: false, error } 반환)
   */
  function saveProfile(userId, profileData) {
    const client = getClient();
    if (!client || !userId || !profileData || typeof profileData !== 'object') {
      return Promise.resolve({ success: false, error: '저장할 프로필 정보가 올바르지 않아요.' });
    }

    // 본인 계정 세션과 일치할 때만 저장 허용 (교차 계정 쓰기 방어)
    const uid = _currentUser && _currentUser.id;
    if (uid && String(uid) !== String(userId)) {
      console.warn('[Supabase] saveProfile 차단: 현재 로그인 사용자와 대상 userId 불일치');
      return Promise.resolve({ success: false, error: '로그인한 계정과 저장 대상이 달라요.' });
    }

    const patch = _buildProfilePatch(profileData);
    if (Object.keys(patch).length === 0) {
      return Promise.resolve({ success: true });
    }

    if (_saveQueue.userId && String(_saveQueue.userId) !== String(userId)) {
      _cancelPendingSaves('계정이 변경되어 이전 저장이 취소되었어요.');
    }

    _saveQueue.userId = userId;
    _saveQueue.pendingPatch = Object.assign(_saveQueue.pendingPatch || {}, patch);

    return new Promise((resolve) => {
      _saveQueue.pendingResolvers.push(resolve);

      // 동일 틱의 연속 저장 요청을 하나로 합친 뒤 직렬 전송
      if (!_saveQueue.inFlight && !_saveQueue.scheduled) {
        _saveQueue.scheduled = true;
        _saveQueue.activePromise = Promise.resolve().then(() => {
          _saveQueue.scheduled = false;
          return _drainSaveQueue();
        });
      }
    });
  }

  /**
   * 유저 코인 증차 및 클라우드 저장
   */
  async function addCoins(userId, amount) {
    const client = getClient();
    if (!client || !userId || !amount) return null;

    try {
      await _waitForSaveQueueIdle();
      const profile = await loadProfile(userId);
      const currentCoins = (profile && typeof profile.coins === 'number') ? profile.coins : 0;
      const newCoins = Math.max(0, currentCoins + amount);

      const res = await saveProfile(userId, { coins: newCoins });
      if (!res || !res.success) return null;
      return newCoins;
    } catch (err) {
      console.warn('[Supabase] 코인 지급 에러:', err);
      return null;
    }
  }

  /**
   * 레벨 및 경험치 클라우드 저장
   */
  async function saveLevelAndExp(userId, level, exp) {
    const client = getClient();
    if (!client || !userId) return { success: false, error: '저장 대상 계정이 없어요.' };
    return await saveProfile(userId, { level, exp });
  }

  /**
   * 특정 유저의 전적 및 프로필 조회 (상대방 전적 확인용)
   */
  async function fetchUserStats(userId) {
    const client = getClient();
    if (!client || !userId) return null;

    try {
      const { data, error } = await client
        .from('profiles')
        .select('id, nickname, avatar_icon, avatar_color, name_color, profile_card, stats, coins, level, exp')
        .eq('id', userId)
        .maybeSingle();

      if (!error && data) {
        return {
          id: data.id,
          nickname: data.nickname || '플레이어',
          avatarIcon: data.avatar_icon || 'fa-solid fa-dog',
          avatarColor: data.avatar_color || '#38a169',
          nameColor: data.name_color || null,
          profileCard: data.profile_card || 'default',
          stats: data.stats || null,
          coins: typeof data.coins === 'number' ? data.coins : 0,
          level: typeof data.level === 'number' ? data.level : 1,
          exp: typeof data.exp === 'number' ? data.exp : 0
        };
      }
      return null;
    } catch (err) {
      console.warn('[Supabase] 상대 전적 조회 에러:', err);
      return null;
    }
  }

  let _presenceChannel = null;
  let _currentPresencePayload = null;
  let _presenceHeartbeatTimer = null;
  const _presenceListeners = [];

  let _lobbyChatChannel = null;
  const _lobbyChatListeners = [];

  function _extractPresenceUsers(channel) {
    if (!channel) return [];
    try {
      const state = channel.presenceState();
      const users = [];
      const seen = new Set();
      for (const key in state) {
        const arr = state[key];
        if (Array.isArray(arr)) {
          arr.forEach(p => {
            const uid = p.presenceKey || key;
            if (!seen.has(uid)) {
              seen.add(uid);
              users.push(p);
            }
          });
        }
      }
      return users;
    } catch (_) {
      return [];
    }
  }

  function _dispatchPresence(users) {
    _presenceListeners.forEach(fn => {
      try { fn(users); } catch (e) { console.error(e); }
    });
  }

  /**
   * 실시간 접속자 Presence 채널 초기화 및 내 정보 브로드캐스트
   */
  function initPresence(userPayload, onSync) {
    const client = getClient();
    if (!client) {
      if (typeof onSync === 'function') onSync([userPayload]);
      return null;
    }

    if (typeof onSync === 'function' && !_presenceListeners.includes(onSync)) {
      _presenceListeners.push(onSync);
    }

    let sessionKey = null;
    try {
      sessionKey = sessionStorage.getItem('gachi_presence_key');
      if (!sessionKey) {
        sessionKey = 'usr_' + Math.random().toString(36).substring(2, 10);
        sessionStorage.setItem('gachi_presence_key', sessionKey);
      }
    } catch (_) {
      sessionKey = 'usr_' + Math.random().toString(36).substring(2, 10);
    }

    _currentPresencePayload = {
      ...userPayload,
      presenceKey: sessionKey,
      updatedAt: Date.now()
    };

    if (_presenceChannel) {
      try {
        _presenceChannel.track(_currentPresencePayload);
      } catch (_) {}
      return _presenceChannel;
    }

    try {
      const channel = client.channel('lobby-online-users', {
        config: {
          presence: { key: sessionKey }
        }
      });

      const handleStateChange = () => {
        const users = _extractPresenceUsers(channel);
        _dispatchPresence(users);
      };

      channel
        .on('presence', { event: 'sync' }, handleStateChange)
        .on('presence', { event: 'join' }, handleStateChange)
        .on('presence', { event: 'leave' }, handleStateChange)
        .subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            try {
              await channel.track(_currentPresencePayload);
            } catch (err) {
              console.warn('[Supabase] Presence track failed:', err);
            }
          }
        });

      _presenceChannel = channel;

      // 6초 주기 하트비트 트래킹으로 접속자 상태 최신 유지
      if (!_presenceHeartbeatTimer) {
        _presenceHeartbeatTimer = setInterval(() => {
          if (_presenceChannel && _currentPresencePayload) {
            try {
              _presenceChannel.track({
                ..._currentPresencePayload,
                updatedAt: Date.now()
              });
            } catch (_) {}
          }
        }, 6000);
      }

      // 탭 포커스 / 화면 복귀 시 즉각 갱신
      if (typeof window !== 'undefined' && !window._presenceEventBound) {
        window._presenceEventBound = true;
        window.addEventListener('focus', () => {
          if (_presenceChannel && _currentPresencePayload) {
            try {
              _presenceChannel.track({
                ..._currentPresencePayload,
                updatedAt: Date.now()
              });
            } catch (_) {}
          }
        });
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible' && _presenceChannel && _currentPresencePayload) {
            try {
              _presenceChannel.track({
                ..._currentPresencePayload,
                updatedAt: Date.now()
              });
            } catch (_) {}
          }
        });
      }

      return channel;
    } catch (err) {
      console.warn('[Supabase] Presence init error:', err);
      if (typeof onSync === 'function') onSync([userPayload]);
      return null;
    }
  }

  /**
   * 실시간 접속자 수동 즉시 새로고침
   */
  async function refreshPresence() {
    if (!_presenceChannel || !_currentPresencePayload) return;
    try {
      await _presenceChannel.track({
        ..._currentPresencePayload,
        updatedAt: Date.now()
      });
      const users = _extractPresenceUsers(_presenceChannel);
      _dispatchPresence(users);
    } catch (err) {
      console.warn('[Supabase] Presence refresh error:', err);
    }
  }

  /**
   * 실시간 접속자 내 상태 업데이트 (닉네임/아바타/레벨 변경 시)
   */
  async function updatePresence(newPayload) {
    if (!_presenceChannel || !_currentPresencePayload) return;
    _currentPresencePayload = { ..._currentPresencePayload, ...newPayload, updatedAt: Date.now() };
    try {
      await _presenceChannel.track(_currentPresencePayload);
    } catch (err) {
      console.warn('[Supabase] Presence update error:', err);
    }
  }

  function onPresenceSync(callback) {
    if (typeof callback === 'function' && !_presenceListeners.includes(callback)) {
      _presenceListeners.push(callback);
    }
  }

  /**
   * 💬 로비 전체 채팅 채널 초기화
   */
  function initLobbyChat(onMessage) {
    if (typeof onMessage === 'function' && !_lobbyChatListeners.includes(onMessage)) {
      _lobbyChatListeners.push(onMessage);
    }
    const client = getClient();
    if (!client) return null;
    if (_lobbyChatChannel) return _lobbyChatChannel;

    try {
      const channel = client.channel('lobby-global-chat', {
        config: {
          broadcast: { self: false }
        }
      });

      channel
        .on('broadcast', { event: 'lobby_msg' }, (eventData) => {
          if (eventData && eventData.payload) {
            _lobbyChatListeners.forEach(fn => {
              try { fn(eventData.payload); } catch (e) { console.error(e); }
            });
          }
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            // 로비 채팅 채널 준비 완료
          }
        });

      _lobbyChatChannel = channel;
      return channel;
    } catch (err) {
      console.warn('[Supabase] Lobby chat init error:', err);
      return null;
    }
  }

  /**
   * 💬 로비 전체 채팅 메시지 전송 (Supabase Realtime Broadcast)
   */
  async function sendLobbyChatMessage(payload) {
    const client = getClient();
    if (!client) return false;
    if (!_lobbyChatChannel) {
      initLobbyChat();
    }
    if (!_lobbyChatChannel) return false;

    try {
      await _lobbyChatChannel.send({
        type: 'broadcast',
        event: 'lobby_msg',
        payload: payload
      });
      return true;
    } catch (err) {
      console.warn('[Supabase] Lobby chat send error:', err);
      return false;
    }
  }

  /**
   * 친구 목록 조회 (DB friends 테이블 연동)
   */
  async function getFriends(userId) {
    const client = getClient();
    if (!client || !userId) return null;
    try {
      const { data, error } = await client
        .from('friends')
        .select('*')
        .eq('user_id', userId);
      if (error) return null;
      return data || [];
    } catch (_) {
      return null;
    }
  }

  /**
   * 친구 추가 (DB friends 테이블)
   */
  async function addFriend(userId, friendName, friendId = null) {
    const client = getClient();
    if (!client || !userId || !friendName) return false;
    try {
      const { error } = await client
        .from('friends')
        .upsert({
          user_id: userId,
          friend_name: friendName,
          friend_id: friendId
        }, { onConflict: 'user_id, friend_name' });
      return !error;
    } catch (_) {
      return false;
    }
  }

  /**
   * 친구 삭제 (DB friends 테이블)
   */
  async function removeFriend(userId, friendName) {
    const client = getClient();
    if (!client || !userId || !friendName) return false;
    try {
      const { error } = await client
        .from('friends')
        .delete()
        .eq('user_id', userId)
        .eq('friend_name', friendName);
      return !error;
    } catch (_) {
      return false;
    }
  }

  return {
    isConfigured,
    getClient,
    init,
    onAuthStateChange,
    getCurrentUser,
    signUp,
    signIn,
    signInWithOAuth,
    signOut,
    loadProfile,
    saveProfile,
    addCoins,
    saveLevelAndExp,
    fetchUserStats,
    initPresence,
    refreshPresence,
    updatePresence,
    onPresenceSync,
    initLobbyChat,
    sendLobbyChatMessage,
    getFriends,
    addFriend,
    removeFriend
  };
})();

if (typeof window !== 'undefined') {
  window.AppSupabase = AppSupabase;
}
