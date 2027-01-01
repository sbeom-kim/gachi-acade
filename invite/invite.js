(function () {
  'use strict';

  var GAME_TITLES = {
    gomoku: '오목',
    chess: '체스',
    onechess: '원 체스',
    janggi: '장기',
    alkkagi: '알까기',
    quoridor: '쿼리도',
    yutnori: '윷놀이',
    yacht: '요트 다이스',
    seotda: '섯다',
    blackjack: '블랙잭',
    colorone: '컬러원',
    tilerummy: '타일 러미',
    codebreaker: '코드 브레이커',
    catchmind: '캐치마인드',
    twentyq: '스무고개',
    baskin31: '베스킨라빈스 31',
    wordchain: '끝말잇기',
    apple: '사과게임',
    typing: '타자연습 대결',
    minesweeper: '지뢰찾기'
  };

  function safeText(val, maxLen) {
    return String(val || '').replace(/[\r\n\t\x00-\x1f\x7f]/g, '').trim().slice(0, maxLen || 32);
  }

  function resolveGameName(raw) {
    var key = safeText(raw, 32).toLowerCase();
    if (GAME_TITLES[key]) return GAME_TITLES[key];
    return safeText(raw, 24) || '게임';
  }

  function parseParams() {
    var params = new URLSearchParams(window.location.search || '');
    var rawRoom = (params.get('room') || '').replace(/\s+/g, '').trim();
    var room = /^\d{4}$/.test(rawRoom) ? rawRoom : '';
    return {
      room: room,
      host: safeText(params.get('host'), 12),
      game: safeText(params.get('game'), 32),
      count: parseInt(params.get('count'), 10) || 0,
      max: parseInt(params.get('max'), 10) || 0
    };
  }

  function renderInfo(info) {
    var titleEl = document.getElementById('invite-title');
    var subEl = document.getElementById('invite-sub');
    var hostEl = document.getElementById('invite-host');
    var gameEl = document.getElementById('invite-game');
    var playersEl = document.getElementById('invite-players');
    var codeEl = document.getElementById('invite-code');
    var linkEl = document.getElementById('invite-fallback-link');

    var hostName = info.host || '친구';
    var gameTitle = resolveGameName(info.game);
    var playersLabel = (info.count > 0 && info.max > 0)
      ? (info.count + ' / ' + info.max + '명')
      : (info.max > 0 ? ('최대 ' + info.max + '명') : '확인 중');

    if (info.closed) {
      if (titleEl) titleEl.textContent = '방이 이미 닫혔어요';
      if (subEl) subEl.textContent = '로비에서 새 방을 만들거나 다른 방에 들어갈 수 있어요.';
    } else if (info.host) {
      if (titleEl) titleEl.textContent = hostName + '님의 초대';
      if (subEl) subEl.textContent = gameTitle + ' 방에서 기다리고 있어요.';
    }

    if (hostEl) hostEl.textContent = hostName;
    if (gameEl) gameEl.textContent = gameTitle;
    if (playersEl) playersEl.textContent = playersLabel;
    if (codeEl) codeEl.textContent = info.room || '——';

    if (linkEl) {
      if (info.room && !info.closed) {
        linkEl.href = '../?room=' + encodeURIComponent(info.room);
      } else {
        linkEl.href = '../';
      }
    }
  }

  function init() {
    var initial = parseParams();
    renderInfo(initial);
    if (!initial.room) return;

    // 실시간 방 정보(누가, 어떤 게임, 몇 명) 조회
    var url = 'https://acadeio-default-rtdb.firebaseio.com/rooms/' + encodeURIComponent(initial.room) + '.json';
    if (typeof window.fetch === 'function') {
      window.fetch(url, { mode: 'cors' })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (room) {
          if (room && typeof room === 'object') {
            renderInfo({
              room: initial.room,
              host: safeText(room.hostName, 12) || initial.host,
              game: safeText(room.game || room.selectedGame, 32) || initial.game,
              count: Number(room.playerCount) || initial.count || 1,
              max: Number(room.maxPlayers) || initial.max || 4,
              closed: false
            });
          } else if (room === null && !initial.host) {
            renderInfo({
              room: initial.room,
              host: '종료됨',
              game: initial.game || '-',
              count: 0,
              max: 0,
              closed: true
            });
          }
        })
        .catch(function (err) {
          console.warn('[Invite] live room lookup skipped:', err);
        });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
