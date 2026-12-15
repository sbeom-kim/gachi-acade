import RAPIER from 'https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.14.0/+esm';

try {
  await RAPIER.init();
  window.RAPIER = RAPIER;
  window.dispatchEvent(new CustomEvent('rapier-ready'));
  console.log('[Rapier3D] WebAssembly 물리 엔진 초기화 완료 (v' + RAPIER.version() + ')');
} catch (e) {
  console.error('[Rapier3D] 초기화 오류:', e);
}
