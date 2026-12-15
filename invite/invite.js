(function () {
  function extractValidRoomCode() {
    try {
      var params = new URLSearchParams(window.location.search || '');
      var raw = (params.get('room') || '').replace(/\s+/g, '').trim();
      return /^\d{4}$/.test(raw) ? raw : '';
    } catch (_) {
      return '';
    }
  }

  function updateFallbackLink(room) {
    try {
      var link = document.getElementById('invite-fallback-link');
      if (link && room) {
        link.href = '../?room=' + encodeURIComponent(room);
      }
    } catch (_) {}
  }

  var room = extractValidRoomCode();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      updateFallbackLink(room);
    });
  } else {
    updateFallbackLink(room);
  }

  try {
    var path = window.location.pathname || '/';
    var basePath = path
      .replace(/\/invite\/index\.html?$/i, '/')
      .replace(/\/invite\/?$/i, '/');
    if (!basePath.endsWith('/')) basePath += '/';
    var target = basePath + (room ? ('?room=' + encodeURIComponent(room)) : '');
    window.location.replace(target);
  } catch (_) {
    window.location.replace('../');
  }
})();
