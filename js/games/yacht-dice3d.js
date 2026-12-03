/**
 * yacht-dice3d.js - 요트 다이스 리얼 3D 물리 엔진 & 프리미엄 카지노 테이블 렌더러 (v3.5.0)
 * - Three.js (r128) WebGL + Rapier3D WASM(@dimforge/rapier3d-compat) 기반 (미로드/오프라인 시 3D 강체 폴백)
 * - 완전 탑뷰 대형 펠트 테이블 + 하단 일체형 5칸 원목 3D 주사위 보관함
 * - 바구니 내부 활발한 난수 교반 물리 + 상단 투명 뚜껑/원통 강제 구속(탈출 0%)
 * - 듀얼 패스(Perspective 물리 무대 + Orthographic 정면 쇼케이스/보관함)로 정렬 시 100% 윗면만 노출 & 3D 주사위 쏙 보관 애니메이션
 */
const YachtDice3D = (() => {
  'use strict';

  // 테이블 뷰포트 (PC·모바일 동일 1.04 : 1 비율 · 펠트가 화면 대부분을 채우고 원목 테두리는 끝부분만 노출)
  const STAGE_ASPECT = 1.04;
  const VIEW_HALF_H = 4.24;
  const VIEW_HALF_W = VIEW_HALF_H * STAGE_ASPECT; // ~4.41

  // 상단 카지노 펠트 플레이 영역 (약 75% 높이)
  const FELT_HALF_W = 4.16;
  const FELT_W = FELT_HALF_W * 2;        // 8.32
  const FELT_MIN_Z = -4.02;
  const FELT_MAX_Z = 2.04;
  const FELT_D = FELT_MAX_Z - FELT_MIN_Z; // 6.06
  const FELT_CENTER_Z = (FELT_MIN_Z + FELT_MAX_Z) / 2; // -0.99

  // 하단 3D 5칸 원목 보관함 도크 (약 25% 높이 — 직교 좌표계와 1:1 정중앙 일치)
  const DOCK_DIVIDER_Z = 2.16;
  const DOCK_Z = 3.18;
  const DOCK_SLOT_STEP = 1.56;
  const DOCK_SLOT_SIZE = 1.34;
  const DOCK_MOLD_OUTER = 1.44;
  const DOCK_VELVET_SIZE = 1.26;

  // 주사위 & 바구니 규격
  const DIE_SIZE = 0.76;
  const DIE_HALF = DIE_SIZE / 2;
  const DIE_CORNER_R = 0.074;

  const CUP_TOP_R = 2.04;
  const CUP_BOT_R = 1.66;
  const CUP_H = 1.50;
  const CUP_INNER_R = 1.50;
  const CUP_MAX_DIE_R = CUP_INNER_R - DIE_HALF * 1.15;
  const CUP_FLOOR_OFFSET = -0.68;
  const CUP_CEIL_OFFSET = 0.94; // 내부 점프·구르기 여유 공간 + 상단 투명 뚜껑 구속
  const CUP_SHAKE_Y = 1.42;

  // 레거시/테스트 호환용 트레이 절반 폭·깊이 상수
  const TRAY_HALF_W = FELT_HALF_W;
  const TRAY_HALF_D = FELT_D / 2;

  // 완전한 탑뷰 카메라 (+X: 우측, -Z: 화면 상단)
  const CAM_POS = { x: 0, y: 12.8, z: 0.001 };
  const CAM_TARGET = { x: 0, y: 0, z: 0 };

  // Three.js BoxGeometry materials 순서: [+X(0), -X(1), +Y(2), -Y(3), +Z(4), -Z(5)]
  // 표준 카지노 주사위 (마주보는 합=7): 1(+Y), 6(-Y), 2(+Z), 5(-Z), 3(+X), 4(-X)
  const FACE_SPECS = [
    { val: 3, normal: [1, 0, 0],  up: [0, 1, 0] },
    { val: 4, normal: [-1, 0, 0], up: [0, 1, 0] },
    { val: 1, normal: [0, 1, 0],  up: [0, 0, -1] },
    { val: 6, normal: [0, -1, 0], up: [0, 0, 1] },
    { val: 2, normal: [0, 0, 1],  up: [0, 1, 0] },
    { val: 5, normal: [0, 0, -1], up: [0, 1, 0] }
  ];

  const REST_FACE_EULER = {
    1: [0, 0, 0],
    2: [-Math.PI / 2, 0, 0],
    3: [0, 0, Math.PI / 2],
    4: [0, 0, -Math.PI / 2],
    5: [Math.PI / 2, 0, 0],
    6: [Math.PI, 0, 0]
  };

  /* ═══════════════════════════════════════════════════════════════
     고품질 난수 & 3D 회전 수학 유틸
     ═══════════════════════════════════════════════════════════════ */
  const _rngBuf = (typeof Uint32Array !== 'undefined') ? new Uint32Array(1) : null;
  function _rand() {
    if (_rngBuf && typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
      globalThis.crypto.getRandomValues(_rngBuf);
      return _rngBuf[0] / 4294967296;
    }
    return Math.random();
  }

  function _randRange(min, max) {
    return min + _rand() * (max - min);
  }

  // 암호학적 CSPRNG + 균등 기각 샘플링(모듈로 편향 0) 기반 완전 공정 1/6 주사위 난수 (부정행위 방지)
  function _rollFairDie1to6() {
    if (_rngBuf && typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
      const limit = 4294967292; // Math.floor(2^32 / 6) * 6
      while (true) {
        globalThis.crypto.getRandomValues(_rngBuf);
        if (_rngBuf[0] < limit) return 1 + (_rngBuf[0] % 6);
      }
    }
    return Math.max(1, Math.min(6, 1 + Math.floor(Math.random() * 6)));
  }

  // Shoemake 방식 균일 분포 SO(3) 단위 쿼터니언 생성 (초기 면 편향 원천 제거)
  function _randomUniformQuat() {
    const u1 = _rand();
    const u2 = _rand() * Math.PI * 2;
    const u3 = _rand() * Math.PI * 2;
    const sq1 = Math.sqrt(1 - u1);
    const sq2 = Math.sqrt(u1);
    return {
      x: sq1 * Math.sin(u2),
      y: sq1 * Math.cos(u2),
      z: sq2 * Math.sin(u3),
      w: sq2 * Math.cos(u3)
    };
  }

  function _normalizeVec3(v) {
    const len = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / len, v[1] / len, v[2] / len];
  }

  function _crossVec3(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }

  function _dotVec3(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  function _rotateVecByQuat(v, qx, qy, qz, qw) {
    const vx = v[0], vy = v[1], vz = v[2];
    const ix = qw * vx + qy * vz - qz * vy;
    const iy = qw * vy + qz * vx - qx * vz;
    const iz = qw * vz + qx * vy - qy * vx;
    const iw = -qx * vx - qy * vy - qz * vz;
    return [
      ix * qw + iw * -qx + iy * -qz - iz * -qy,
      iy * qw + iw * -qy + iz * -qx - ix * -qz,
      iz * qw + iw * -qz + ix * -qy - iy * -qx
    ];
  }

  function _quatFromEulerXYZ(rx, ry, rz) {
    const cx = Math.cos(rx * 0.5), sx = Math.sin(rx * 0.5);
    const cy = Math.cos(ry * 0.5), sy = Math.sin(ry * 0.5);
    const cz = Math.cos(rz * 0.5), sz = Math.sin(rz * 0.5);
    return {
      x: sx * cy * cz + cx * sy * sz,
      y: cx * sy * cz - sx * cy * sz,
      z: cx * cy * sz + sx * sy * cz,
      w: cx * cy * cz - sx * sy * sz
    };
  }

  function _quatMultiply(a, b) {
    return {
      x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
      y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
      z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
      w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
    };
  }

  function _normalizeQuat(q) {
    const len = Math.hypot(q.x, q.y, q.z, q.w) || 1;
    return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
  }

  function _slerpQuat(a, b, t) {
    let bx = b.x, by = b.y, bz = b.z, bw = b.w;
    let dot = a.x * bx + a.y * by + a.z * bz + a.w * bw;
    if (dot < 0) {
      dot = -dot;
      bx = -bx; by = -by; bz = -bz; bw = -bw;
    }
    if (dot > 0.9995) {
      return _normalizeQuat({
        x: a.x + (bx - a.x) * t,
        y: a.y + (by - a.y) * t,
        z: a.z + (bz - a.z) * t,
        w: a.w + (bw - a.w) * t
      });
    }
    const theta0 = Math.acos(Math.min(1, Math.max(-1, dot)));
    const sinTheta0 = Math.sin(theta0);
    const theta = theta0 * t;
    const s0 = Math.cos(theta) - dot * (Math.sin(theta) / sinTheta0);
    const s1 = Math.sin(theta) / sinTheta0;
    return {
      x: s0 * a.x + s1 * bx,
      y: s0 * a.y + s1 * by,
      z: s0 * a.z + s1 * bz,
      w: s0 * a.w + s1 * bw
    };
  }

  // 로컬 바디 프레임에서 toVal의 윗면 법선을 fromVal의 윗면 법선 위치로 사상하는 큐브 대칭 회전 Q_remap
  // => q_phys(T) * Q_remap 는 물리 착지 자세와 기울기·바운스를 유지한 채 정확히 toVal 눈이 위로 오게 함
  function _computeFaceRemapQuat(fromVal, toVal) {
    if (fromVal === toVal) return { x: 0, y: 0, z: 0, w: 1 };
    const eFrom = REST_FACE_EULER[fromVal] || [0, 0, 0];
    const eTo = REST_FACE_EULER[toVal] || [0, 0, 0];
    const rFrom = _quatFromEulerXYZ(eFrom[0], eFrom[1], eFrom[2]);
    const rTo = _quatFromEulerXYZ(eTo[0], eTo[1], eTo[2]);
    const rFromConj = { x: -rFrom.x, y: -rFrom.y, z: -rFrom.z, w: rFrom.w };
    return _normalizeQuat(_quatMultiply(rFromConj, rTo));
  }

  // 물리 궤적의 자연스러운 낙하·바운스는 그대로 유지하되,
  // 실제 최종 눈금은 물리 조작이 불가능한 1/6 공정 난수(targetValues)로 떨어지도록 보정
  function _remapPourFrames(frames, finalStates, activeIndices, targetValues) {
    const settledMap = {};
    if (!Array.isArray(frames) || !frames.length) {
      activeIndices.forEach((idx) => {
        settledMap[idx] = (targetValues && targetValues[idx]) ? targetValues[idx] : _rollFairDie1to6();
      });
      return settledMap;
    }
    const finalFrame = frames[frames.length - 1];
    const blendStart = frames.length > 4 ? 2 : 0;
    const effectiveSpan = Math.max(1, Math.min(10, Math.floor(frames.length * 0.35), frames.length - blendStart));
    const identQ = { x: 0, y: 0, z: 0, w: 1 };

    activeIndices.forEach((idx) => {
      const st = finalStates && finalStates[idx];
      const targetVal = (targetValues && targetValues[idx]) ? targetValues[idx] : _rollFairDie1to6();
      settledMap[idx] = targetVal;
      if (!st) return;

      const { val: physVal, dot } = readTopFaceFromQuat(st.qx, st.qy, st.qz, st.qw);
      const remapQ = _computeFaceRemapQuat(physVal, targetVal);

      if (physVal !== targetVal) {
        for (let f = blendStart; f < frames.length; f++) {
          const fp = frames[f] && frames[f][idx];
          if (!fp) continue;
          const u = Math.max(0, Math.min(1, (f - blendStart + 1) / effectiveSpan));
          const s = u * u * (3 - 2 * u);
          const curRemap = s >= 0.9999 ? remapQ : _slerpQuat(identQ, remapQ, s);
          const remapped = _normalizeQuat(_quatMultiply({ x: fp[3], y: fp[4], z: fp[5], w: fp[6] }, curRemap));
          fp[3] = Math.round(remapped.x * 1000) / 1000;
          fp[4] = Math.round(remapped.y * 1000) / 1000;
          fp[5] = Math.round(remapped.z * 1000) / 1000;
          fp[6] = Math.round(remapped.w * 1000) / 1000;
        }
      }

      const remappedFinal = _normalizeQuat(_quatMultiply({ x: st.qx, y: st.qy, z: st.qz, w: st.qw }, remapQ));
      if (dot < 0.96) {
        const flatQ = getRestQuatForFace(targetVal, Math.atan2(remappedFinal.y, remappedFinal.w) * 2);
        finalFrame[idx] = [
          Math.round(st.x * 1000) / 1000,
          DIE_HALF,
          Math.round(st.z * 1000) / 1000,
          Math.round(flatQ.x * 1000) / 1000,
          Math.round(flatQ.y * 1000) / 1000,
          Math.round(flatQ.z * 1000) / 1000,
          Math.round(flatQ.w * 1000) / 1000
        ];
      }
    });
    return settledMap;
  }

  function _quatFromMat3(m00, m01, m02, m10, m11, m12, m20, m21, m22) {
    const tr = m00 + m11 + m22;
    let qx, qy, qz, qw;
    if (tr > 0) {
      const s = Math.sqrt(tr + 1.0) * 2;
      qw = 0.25 * s;
      qx = (m21 - m12) / s;
      qy = (m02 - m20) / s;
      qz = (m10 - m01) / s;
    } else if (m00 > m11 && m00 > m22) {
      const s = Math.sqrt(1.0 + m00 - m11 - m22) * 2;
      qw = (m21 - m12) / s;
      qx = 0.25 * s;
      qy = (m01 + m10) / s;
      qz = (m02 + m20) / s;
    } else if (m11 > m22) {
      const s = Math.sqrt(1.0 + m11 - m00 - m22) * 2;
      qw = (m02 - m20) / s;
      qx = (m01 + m10) / s;
      qy = 0.25 * s;
      qz = (m12 + m21) / s;
    } else {
      const s = Math.sqrt(1.0 + m22 - m00 - m11) * 2;
      qw = (m10 - m01) / s;
      qx = (m02 + m20) / s;
      qy = (m12 + m21) / s;
      qz = 0.25 * s;
    }
    const len = Math.hypot(qx, qy, qz, qw) || 1;
    return { x: qx / len, y: qy / len, z: qz / len, w: qw / len };
  }

  function readTopFaceFromQuat(qx, qy, qz, qw) {
    let bestVal = 1;
    let bestDot = -Infinity;
    for (let i = 0; i < FACE_SPECS.length; i++) {
      const spec = FACE_SPECS[i];
      const worldN = _rotateVecByQuat(spec.normal, qx, qy, qz, qw);
      if (worldN[1] > bestDot) {
        bestDot = worldN[1];
        bestVal = spec.val;
      }
    }
    return { val: bestVal, dot: bestDot };
  }

  function getRestQuatForFace(val, yawRad = 0) {
    const e = REST_FACE_EULER[val] || REST_FACE_EULER[1];
    const baseQ = _quatFromEulerXYZ(e[0], e[1], e[2]);
    const yawQ = _quatFromEulerXYZ(0, yawRad, 0);
    return _quatMultiply(yawQ, baseQ);
  }

  function getShowcaseQuatForFace(faceVal, camPos = CAM_POS, camTarget = CAM_TARGET) {
    const spec = FACE_SPECS.find(s => s.val === faceVal) || FACE_SPECS[2];
    const lz = spec.normal;
    const ly = spec.up;
    const lx = _normalizeVec3(_crossVec3(ly, lz));

    const camDir = _normalizeVec3([
      camPos.x - camTarget.x,
      camPos.y - camTarget.y,
      camPos.z - camTarget.z
    ]);
    const isTopDown = Math.abs(_dotVec3([0, 1, 0], camDir)) > 0.985;
    const refUp = isTopDown ? [0, 0, -1] : [0, 1, 0];
    const upProjRaw = [
      refUp[0] - camDir[0] * _dotVec3(refUp, camDir),
      refUp[1] - camDir[1] * _dotVec3(refUp, camDir),
      refUp[2] - camDir[2] * _dotVec3(refUp, camDir)
    ];
    const wy = _normalizeVec3(
      Math.hypot(upProjRaw[0], upProjRaw[1], upProjRaw[2]) > 1e-4 ? upProjRaw : [0, 0, -1]
    );
    const wx = _normalizeVec3(_crossVec3(wy, camDir));
    const wz = camDir;

    const m00 = wx[0] * lx[0] + wy[0] * ly[0] + wz[0] * lz[0];
    const m01 = wx[0] * lx[1] + wy[0] * ly[1] + wz[0] * lz[1];
    const m02 = wx[0] * lx[2] + wy[0] * ly[2] + wz[0] * lz[2];
    const m10 = wx[1] * lx[0] + wy[1] * ly[0] + wz[1] * lz[0];
    const m11 = wx[1] * lx[1] + wy[1] * ly[1] + wz[1] * lz[1];
    const m12 = wx[1] * lx[2] + wy[1] * ly[2] + wz[1] * lz[2];
    const m20 = wx[2] * lx[0] + wy[2] * ly[0] + wz[2] * lz[0];
    const m21 = wx[2] * lx[1] + wy[2] * ly[1] + wz[2] * lz[1];
    const m22 = wx[2] * lx[2] + wy[2] * ly[2] + wz[2] * lz[2];
    return _quatFromMat3(m00, m01, m02, m10, m11, m12, m20, m21, m22);
  }

  // 기운 바구니(상·하단 림 외곽 반경 포함)의 로컬 최하단 Y 오프셋 계산 (바닥·테두리 관통 원천 방지)
  function _computeCupMinLocalY(rx, rz) {
    const uy = Math.abs(Math.cos(rx) * Math.cos(rz));
    const sinTilt = Math.sqrt(Math.max(0, 1 - uy * uy));
    const topRimH = CUP_H * 0.5 + 0.11;       // 0.86
    const topRimR = (CUP_TOP_R - 0.03) + 0.11; // 2.12
    const botBaseH = -CUP_H * 0.5;             // -0.75
    const botBaseR = CUP_BOT_R + 0.05;         // 1.71
    const yTopMin = topRimH * uy - topRimR * sinTilt;
    const yBotMin = botBaseH * uy - botBaseR * sinTilt;
    return Math.min(yTopMin, yBotMin);
  }

  function _worldToCupLocal(dx, dy, dz, rx, rz) {
    const crx = Math.cos(rx), srx = Math.sin(rx);
    const crz = Math.cos(rz), srz = Math.sin(rz);
    const y1 = dy * crx + dz * srx;
    const z1 = -dy * srx + dz * crx;
    return [
      dx * crz + y1 * srz,
      -dx * srz + y1 * crz,
      z1
    ];
  }

  function _cupLocalToWorld(lx, ly, lz, rx, rz) {
    const crx = Math.cos(rx), srx = Math.sin(rx);
    const crz = Math.cos(rz), srz = Math.sin(rz);
    const x1 = lx * crz - ly * srz;
    const y1 = lx * srz + ly * crz;
    return [
      x1,
      y1 * crx - lz * srx,
      y1 * srx + lz * crx
    ];
  }

  // 물리 시뮬레이션과 3D 시각 바구니가 100% 공유하는 쏟기 궤적 (바구니가 뒤/위로 빠지면서 입구로만 쏟아짐)
  function _computeCupPourPose(elapsedMs, cs, pd) {
    const tiltDuration = 220;
    const exitDuration = 340;
    const totalCupMs = tiltDuration + exitDuration;
    if (elapsedMs >= totalCupMs) {
      return { px: -18, py: 18, pz: -18, rx: 0, rz: 0, visible: false };
    }
    const csx = (cs && typeof cs.x === 'number') ? cs.x : 0;
    const csy = (cs && typeof cs.y === 'number') ? cs.y : CUP_SHAKE_Y;
    const csz = (cs && typeof cs.z === 'number') ? cs.z : FELT_CENTER_Z;
    const crx = (cs && typeof cs.rotX === 'number') ? cs.rotX : 0;
    const crz = (cs && typeof cs.rotZ === 'number') ? cs.rotZ : 0;
    const pdx = (pd && typeof pd.x === 'number') ? pd.x : 0.35;
    const pdz = (pd && typeof pd.z === 'number') ? pd.z : 0.94;
    const maxTilt = 0.88;

    let px, py, pz, rx, rz;
    if (elapsedMs <= tiltDuration) {
      const p = Math.max(0, elapsedMs / tiltDuration);
      const s = p * p * (3 - 2 * p);
      const pull = 1.65 * (p * p);
      px = csx - pdx * pull;
      pz = csz - pdz * pull;
      rx = crx + pdz * maxTilt * s;
      rz = crz - pdx * maxTilt * s;
      py = csy + 0.72 * s;
    } else {
      const p = Math.min(1, (elapsedMs - tiltDuration) / exitDuration);
      const easeInOut = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      const easeOut = 1 - Math.pow(1 - p, 2);
      const glide = 1.65 + easeInOut * 7.5;
      const tiltBack = maxTilt * (1 - p * 0.30);
      px = csx - pdx * glide;
      pz = csz - pdz * glide;
      rx = crx + pdz * tiltBack;
      rz = crz - pdx * tiltBack;
      py = csy + 0.72 + easeOut * 1.18;
    }
    const minLocalY = _computeCupMinLocalY(rx, rz);
    const overDock = (pz + 2.15) > DOCK_DIVIDER_Z;
    const nearBorder = Math.abs(px) > (FELT_HALF_W - 2.15) || pz < (FELT_MIN_Z + 2.15) || overDock;
    const safeFloorY = overDock ? 0.96 : (nearBorder ? 0.78 : 0.22);
    py = Math.max(py, safeFloorY - minLocalY);
    return { px, py, pz, rx, rz, visible: true };
  }

  // 쏟는 중 주사위가 바구니 바닥/옆벽을 절대 뚫지 않고 반드시 열린 윗입구로만 빠져나오도록 구속
  function _enforceCupPourConstraint(pos, vel, dieIdx, cupPose, exitedMap) {
    if (!cupPose || !cupPose.visible) return null;
    let [lx, ly, lz] = _worldToCupLocal(
      pos.x - cupPose.px,
      pos.y - cupPose.py,
      pos.z - cupPose.pz,
      cupPose.rx,
      cupPose.rz
    );
    const floorClearY = CUP_FLOOR_OFFSET + DIE_HALF;
    const mouthY = CUP_H * 0.5;
    const exitMouthY = mouthY + DIE_HALF * 0.42;
    const tHeight = Math.max(0, Math.min(1, (ly + CUP_H * 0.5) / CUP_H));
    const innerR = 1.48 + tHeight * 0.34;
    const outerR = 1.72 + tHeight * 0.42;
    let r = Math.hypot(lx, lz);
    let modified = false;

    if (!exitedMap[dieIdx]) {
      if (ly >= exitMouthY) {
        exitedMap[dieIdx] = true;
        return null;
      }
      if (ly < floorClearY) {
        ly = floorClearY;
        modified = true;
      }
      const maxInnerR = innerR - DIE_HALF;
      if (ly < mouthY && r > maxInnerR && r > 1e-4) {
        const k = maxInnerR / r;
        lx *= k;
        lz *= k;
        modified = true;
      }
    } else if (ly >= CUP_FLOOR_OFFSET - DIE_HALF && ly < exitMouthY && r < outerR + DIE_HALF) {
      // 이미 입구로 빠져나온 주사위도 후퇴 중인 바구니 외벽에 뚫리지 않도록 보호
      if (ly > -0.1) {
        ly = exitMouthY;
      } else {
        const pushR = outerR + DIE_HALF + 0.02;
        if (r > 1e-4) {
          lx = (lx / r) * pushR;
          lz = (lz / r) * pushR;
        } else {
          lx = pushR;
        }
      }
      modified = true;
    }

    if (!modified) return null;
    const [wx, wy, wz] = _cupLocalToWorld(lx, ly, lz, cupPose.rx, cupPose.rz);
    const nextPos = { x: cupPose.px + wx, y: Math.max(DIE_HALF, cupPose.py + wy), z: cupPose.pz + wz };
    const [vlx, vly, vlz] = _worldToCupLocal(vel.x, vel.y, vel.z, cupPose.rx, cupPose.rz);
    let nvly = vly;
    if (nvly < 0.4) nvly = 0.65;
    const [vwx, vwy, vwz] = _cupLocalToWorld(vlx, nvly, vlz, cupPose.rx, cupPose.rz);
    return { pos: nextPos, vel: { x: vwx, y: vwy, z: vwz } };
  }

  function _clampSpeed(vx, vy, vz, maxSpd) {
    const s = Math.hypot(vx, vy, vz);
    if (s > maxSpd && s > 1e-4) {
      const k = maxSpd / s;
      return [vx * k, vy * k, vz * k];
    }
    return [vx, vy, vz];
  }

  /* ═══════════════════════════════════════════════════════════════
     순수 JS 3D 강체 물리 폴백 (Rapier3D 미로드·오프라인·테스트 환경용)
     ═══════════════════════════════════════════════════════════════ */
  class _FallbackPhysicsWorld {
    constructor(diceIndices, initStates) {
      this.bodies = {};
      this.cup = { x: 0, y: CUP_SHAKE_Y, z: FELT_CENTER_Z, vx: 0, vz: 0, prevVx: 0, prevVz: 0, ax: 0, az: 0, active: true };
      diceIndices.forEach((idx, rank) => {
        const st = initStates && initStates[idx];
        const ang = (rank / Math.max(1, diceIndices.length)) * Math.PI * 2;
        const rad = diceIndices.length > 1 ? 0.74 : 0;
        const baseQ = getRestQuatForFace((idx % 6) + 1, (rank - 2) * 0.36);
        this.bodies[idx] = {
          x: st ? st.x : Math.cos(ang) * rad,
          y: st ? st.y : CUP_SHAKE_Y + CUP_FLOOR_OFFSET + DIE_HALF + 0.01,
          z: st ? st.z : FELT_CENTER_Z + Math.sin(ang) * rad,
          qx: st ? st.qx : baseQ.x,
          qy: st ? st.qy : baseQ.y,
          qz: st ? st.qz : baseQ.z,
          qw: st ? st.qw : baseQ.w,
          vx: st ? (st.vx || 0) : 0,
          vy: st ? (st.vy || 0) : 0,
          vz: st ? (st.vz || 0) : 0,
          wx: st ? (st.wx || 0) : 0,
          wy: st ? (st.wy || 0) : 0,
          wz: st ? (st.wz || 0) : 0
        };
      });
    }

    setCup(x, y, z, vx, vz, active) {
      const nvx = vx || 0;
      const nvz = vz || 0;
      this.cup.ax = Math.max(-180, Math.min(180, (nvx - this.cup.vx) * 60));
      this.cup.az = Math.max(-180, Math.min(180, (nvz - this.cup.vz) * 60));
      this.cup.x = x;
      this.cup.y = y;
      this.cup.z = z;
      this.cup.vx = nvx;
      this.cup.vz = nvz;
      this.cup.active = active !== false;
    }

    _clampInsideCup(b, cupFloorY, cupCeilY, hits, recordHits) {
      const half = DIE_HALF;
      const cupSpd = Math.hypot(this.cup.vx, this.cup.vz);
      const cupAcc = Math.hypot(this.cup.ax, this.cup.az);
      const isCupMoving = cupSpd > 0.5 || cupAcc > 10.0;
      const agitate = isCupMoving ? Math.min(1.6, cupSpd / 9.5 + cupAcc / 85) : 0;

      if (b.y - half < cupFloorY) {
        const imp = Math.abs(b.vy);
        b.y = cupFloorY + half;
        if (isCupMoving) {
          // 바구니가 실제로 움직일 때만 바닥에서 활발히 튀어오르며 구르도록 교반
          const hop = 1.0 + agitate * 2.5 + _rand() * (1.2 + agitate * 1.4);
          b.vy = Math.max(imp * 0.54, hop);
          b.vx += (this.cup.vx - b.vx) * 0.28 + _randRange(-2.4, 2.4) * (0.4 + agitate);
          b.vz += (this.cup.vz - b.vz) * 0.28 + _randRange(-2.4, 2.4) * (0.4 + agitate);
          b.wx += (b.vz - this.cup.vz) * 1.15 + _randRange(-10, 10) * (0.5 + agitate * 0.6);
          b.wy += _randRange(-9, 9) * (0.5 + agitate * 0.5);
          b.wz += -(b.vx - this.cup.vx) * 1.15 + _randRange(-10, 10) * (0.5 + agitate * 0.6);
          if (recordHits && (imp > 1.5 || agitate > 0.35)) {
            hits.push({ vel: Math.min(1, Math.max(imp / 9, agitate * 0.55)), surface: 'wood' });
          }
        } else {
          // 바구니가 정지 상태면 제자리 마찰 감속 후 안착 (가만히 있는데 튀지 않음)
          b.vy = imp > 1.2 ? imp * 0.18 : 0;
          b.vx *= 0.78;
          b.vz *= 0.78;
          b.wx *= 0.70;
          b.wy *= 0.70;
          b.wz *= 0.70;
          if (Math.hypot(b.vx, b.vz) < 0.08) { b.vx = 0; b.vz = 0; }
          if (Math.hypot(b.wx, b.wy, b.wz) < 0.14) { b.wx = 0; b.wy = 0; b.wz = 0; }
        }
      } else if (b.y + half > cupCeilY) {
        // 상단 투명 막 반발 (바구니 위로 절대 튀어나가지 않음)
        b.y = cupCeilY - half;
        b.vy = -Math.max(1.2, Math.abs(b.vy) * 0.52);
        if (isCupMoving) {
          b.wx += _randRange(-8, 8);
          b.wz += _randRange(-8, 8);
        }
      }

      const dx = b.x - this.cup.x;
      const dz = b.z - this.cup.z;
      const dist = Math.hypot(dx, dz);
      if (dist > CUP_MAX_DIE_R && dist > 1e-4) {
        const nx = dx / dist, nz = dz / dist;
        b.x = this.cup.x + nx * CUP_MAX_DIE_R;
        b.z = this.cup.z + nz * CUP_MAX_DIE_R;
        const vn = (b.vx - this.cup.vx) * nx + (b.vz - this.cup.vz) * nz;
        if (vn > 0) {
          b.vx -= 1.55 * vn * nx;
          b.vz -= 1.55 * vn * nz;
          if (isCupMoving) {
            // 둥근 내벽을 타고 회전하며 소용돌이치는 구르기 토크
            const tx = -nz, tz = nx;
            b.vx += tx * (0.6 + agitate * 1.3) * (_rand() > 0.5 ? 1 : -1);
            b.vz += tz * (0.6 + agitate * 1.3) * (_rand() > 0.5 ? 1 : -1);
            b.vy += Math.min(2.6, vn * 0.25 + 0.5);
            b.wx += nz * vn * 2.1 + _randRange(-6, 6);
            b.wz -= nx * vn * 2.1 + _randRange(-6, 6);
            if (recordHits && vn > 1.1) hits.push({ vel: Math.min(1, vn / 8), surface: 'wood' });
          } else {
            b.vx *= 0.72;
            b.vz *= 0.72;
          }
        }
      }
      const cl = _clampSpeed(b.vx, b.vy, b.vz, 15.5);
      b.vx = cl[0]; b.vy = cl[1]; b.vz = cl[2];
      const cw = _clampSpeed(b.wx, b.wy, b.wz, 28);
      b.wx = cw[0]; b.wy = cw[1]; b.wz = cw[2];
    }

    step(dt = 1 / 60) {
      const hits = [];
      const keys = Object.keys(this.bodies);
      const half = DIE_HALF;
      const cupFloorY = this.cup.y + CUP_FLOOR_OFFSET;
      const cupCeilY = this.cup.y + CUP_CEIL_OFFSET;

      for (let k = 0; k < keys.length; k++) {
        const b = this.bodies[keys[k]];
        b.vy -= 26.0 * dt;

        // 흔드는 동안 관성 가속도(바구니 급선회) 반영
        if (this.cup.active) {
          b.vx -= this.cup.ax * 0.055 * dt;
          b.vz -= this.cup.az * 0.055 * dt;
        }

        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;

        // 각속도 -> 쿼터니언 적분
        const wLen = Math.hypot(b.wx, b.wy, b.wz);
        if (wLen > 1e-4) {
          const ang = wLen * dt * 0.5;
          const s = Math.sin(ang) / wLen;
          const dq = { x: b.wx * s, y: b.wy * s, z: b.wz * s, w: Math.cos(ang) };
          const nextQ = _quatMultiply(dq, { x: b.qx, y: b.qy, z: b.qz, w: b.qw });
          const nLen = Math.hypot(nextQ.x, nextQ.y, nextQ.z, nextQ.w) || 1;
          b.qx = nextQ.x / nLen;
          b.qy = nextQ.y / nLen;
          b.qz = nextQ.z / nLen;
          b.qw = nextQ.w / nLen;
        }

        if (this.cup.active) {
          this._clampInsideCup(b, cupFloorY, cupCeilY, hits, true);
        } else {
          // 펠트 바닥 충돌 + 자연스러운 구르기 안착 토크
          if (b.y - half < 0) {
            const impactSpd = Math.abs(b.vy);
            b.y = half;
            b.vy = impactSpd > 0.85 ? impactSpd * 0.28 : 0;
            b.vx *= 0.78;
            b.vz *= 0.78;
            b.wx = b.vz * 1.2 + b.wx * 0.74;
            b.wz = -b.vx * 1.2 + b.wz * 0.74;
            b.wy *= 0.75;
            if (impactSpd > 1.2) hits.push({ vel: Math.min(1, impactSpd / 12), surface: 'felt' });
          }
          if (b.y <= half + 0.06) {
            const { val, dot } = readTopFaceFromQuat(b.qx, b.qy, b.qz, b.qw);
            if (dot < 0.996) {
              const targetSpec = FACE_SPECS.find(s => s.val === val) || FACE_SPECS[2];
              const rotN = _rotateVecByQuat(targetSpec.normal, b.qx, b.qy, b.qz, b.qw);
              const torqueAxis = _crossVec3(rotN, [0, 1, 0]);
              const settleStrength = (1 - dot) * 26.0 + 3.2;
              b.wx += torqueAxis[0] * settleStrength * dt * 10;
              b.wy += torqueAxis[1] * settleStrength * dt * 10;
              b.wz += torqueAxis[2] * settleStrength * dt * 10;
            }
            b.vx *= 0.935;
            b.vz *= 0.935;
            b.wx *= 0.86;
            b.wy *= 0.85;
            b.wz *= 0.86;
          }

          // 펠트 외곽 4면 원목 벽 반발 (하단 보관함 영역 침범 불가)
          const minX = -FELT_HALF_W + half + 0.08;
          const maxX = FELT_HALF_W - half - 0.08;
          const minZ = FELT_MIN_Z + half + 0.08;
          const maxZ = FELT_MAX_Z - half - 0.08;
          if (b.x > maxX) {
            const s = Math.abs(b.vx);
            b.x = maxX;
            b.vx = -s * 0.42;
            b.wz += s * 0.9;
            if (s > 1.1) hits.push({ vel: Math.min(1, s / 10), surface: 'wood' });
          } else if (b.x < minX) {
            const s = Math.abs(b.vx);
            b.x = minX;
            b.vx = s * 0.42;
            b.wz -= s * 0.9;
            if (s > 1.1) hits.push({ vel: Math.min(1, s / 10), surface: 'wood' });
          }
          if (b.z > maxZ) {
            const s = Math.abs(b.vz);
            b.z = maxZ;
            b.vz = -s * 0.42;
            b.wx -= s * 0.9;
            if (s > 1.1) hits.push({ vel: Math.min(1, s / 10), surface: 'wood' });
          } else if (b.z < minZ) {
            const s = Math.abs(b.vz);
            b.z = minZ;
            b.vz = s * 0.42;
            b.wx += s * 0.9;
            if (s > 1.1) hits.push({ vel: Math.min(1, s / 10), surface: 'wood' });
          }
        }
      }

      // 주사위 간 3D 탄성 충돌
      const minDist = DIE_SIZE * 1.06;
      for (let i = 0; i < keys.length; i++) {
        for (let j = i + 1; j < keys.length; j++) {
          const a = this.bodies[keys[i]];
          const b = this.bodies[keys[j]];
          const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist < minDist && dist > 1e-4) {
            const nx = dx / dist, ny = dy / dist, nz = dz / dist;
            const overlap = (minDist - dist) * 0.52;
            a.x -= nx * overlap; a.y -= ny * overlap; a.z -= nz * overlap;
            b.x += nx * overlap; b.y += ny * overlap; b.z += nz * overlap;
            const rvx = b.vx - a.vx, rvy = b.vy - a.vy, rvz = b.vz - a.vz;
            const vn = rvx * nx + rvy * ny + rvz * nz;
            if (vn < 0) {
              const jImp = -(this.cup.active ? 1.52 : 1.32) * vn * 0.5;
              a.vx -= jImp * nx; a.vy -= jImp * ny; a.vz -= jImp * nz;
              b.vx += jImp * nx; b.vy += jImp * ny; b.vz += jImp * nz;
              const spinBoost = this.cup.active ? 9.5 : 4.2;
              a.wx += _randRange(-spinBoost, spinBoost);
              a.wz += _randRange(-spinBoost, spinBoost);
              b.wx += _randRange(-spinBoost, spinBoost);
              b.wz += _randRange(-spinBoost, spinBoost);
              if (-vn > 1.3) hits.push({ vel: Math.min(1, -vn / 10), surface: 'dice' });
            }
          }
        }
      }

      // 주사위 간 충돌 분리 후에도 바구니 내부 강제 구속 (탈출 원천 차단)
      if (this.cup.active) {
        for (let k = 0; k < keys.length; k++) {
          this._clampInsideCup(this.bodies[keys[k]], cupFloorY, cupCeilY, hits, false);
        }
      }
      return hits;
    }

    getState(idx) {
      const b = this.bodies[idx];
      return b ? { ...b } : null;
    }

    isAllSleeping() {
      const keys = Object.keys(this.bodies);
      for (let k = 0; k < keys.length; k++) {
        const b = this.bodies[keys[k]];
        const lin = Math.hypot(b.vx, b.vy, b.vz);
        const ang = Math.hypot(b.wx, b.wy, b.wz);
        if (b.y > DIE_HALF + 0.08 || lin > 0.16 || ang > 0.28) return false;
      }
      return true;
    }

    nudgeCockedDice() {
      const keys = Object.keys(this.bodies);
      keys.forEach((k) => {
        const b = this.bodies[k];
        const { dot } = readTopFaceFromQuat(b.qx, b.qy, b.qz, b.qw);
        if (dot < 0.96) {
          b.vy += 2.2;
          b.wx += _randRange(-9, 9);
          b.wz += _randRange(-9, 9);
        }
      });
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     프리미엄 카지노 텍스처 & 라운드 주사위 지오메트리
     ═══════════════════════════════════════════════════════════════ */
  function _createFaceTexture(THREE, val) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    // 고급 아이보리 레진 베이스 + 은은한 표면 입체 음영
    const bgGrad = ctx.createRadialGradient(118, 116, 22, 128, 128, 176);
    bgGrad.addColorStop(0, '#fffefb');
    bgGrad.addColorStop(0.72, '#faf5ea');
    bgGrad.addColorStop(1, '#dfd4be');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 256, 256);

    // 모서리 라운드 인셋 베벨 음영
    ctx.strokeStyle = 'rgba(64, 46, 26, 0.16)';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 246);

    const drawPip = (cx, cy, r, color) => {
      ctx.save();
      // 음각 홈 테두리 하이라이트
      ctx.beginPath();
      ctx.arc(cx, cy + 2.2, r + 2.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.fill();

      // 깊은 홈 그림자
      ctx.beginPath();
      ctx.arc(cx, cy - 1, r + 1.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.fill();

      // 메인 눈금 도색
      const pg = ctx.createRadialGradient(cx + r * 0.18, cy + r * 0.18, r * 0.08, cx, cy, r);
      pg.addColorStop(0, color === '#cf1b22' ? '#ef4444' : '#1f2937');
      pg.addColorStop(1, color);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = pg;
      ctx.fill();

      // 미세 광택 하이라이트
      ctx.beginPath();
      ctx.arc(cx - r * 0.3, cy - r * 0.3, Math.max(2.5, r * 0.22), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.30)';
      ctx.fill();
      ctx.restore();
    };

    const p = [66, 128, 190];
    const r = 22.0;
    const ink = '#0d1117';
    if (val === 1) {
      drawPip(128, 128, 36, '#cf1b22');
    } else if (val === 2) {
      drawPip(p[0], p[0], r, ink);
      drawPip(p[2], p[2], r, ink);
    } else if (val === 3) {
      drawPip(p[0], p[0], r, ink);
      drawPip(p[1], p[1], r, ink);
      drawPip(p[2], p[2], r, ink);
    } else if (val === 4) {
      drawPip(p[0], p[0], r, ink);
      drawPip(p[2], p[0], r, ink);
      drawPip(p[0], p[2], r, ink);
      drawPip(p[2], p[2], r, ink);
    } else if (val === 5) {
      drawPip(p[0], p[0], r, ink);
      drawPip(p[2], p[0], r, ink);
      drawPip(p[1], p[1], r, ink);
      drawPip(p[0], p[2], r, ink);
      drawPip(p[2], p[2], r, ink);
    } else if (val === 6) {
      drawPip(p[0], p[0], r, ink);
      drawPip(p[2], p[0], r, ink);
      drawPip(p[0], p[1], r, ink);
      drawPip(p[2], p[1], r, ink);
      drawPip(p[0], p[2], r, ink);
      drawPip(p[2], p[2], r, ink);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 4;
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // 프리미엄 512x512 딥 버건디/크림슨 레드 카지노 울 펠트 텍스처 + 범프맵
  function _createCasinoFeltTextures(THREE) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');

    // 1. 고급 크림슨/버건디 레드 중앙 스포트라이트 + 가장자리 깊은 음영 그라데이션
    const rad = ctx.createRadialGradient(256, 244, 24, 256, 256, 365);
    rad.addColorStop(0, '#8f1d24');
    rad.addColorStop(0.54, '#6d1319');
    rad.addColorStop(0.86, '#490a0f');
    rad.addColorStop(1, '#2b0407');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, 512, 512);

    // 2. 미세 울 직조 결 (대각선 트윌 위브)
    ctx.strokeStyle = 'rgba(255, 224, 224, 0.026)';
    ctx.lineWidth = 1;
    for (let i = -512; i < 1024; i += 5) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 512, 512);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.06)';
    for (let i = -512; i < 1024; i += 7) {
      ctx.beginPath();
      ctx.moveTo(i + 512, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
    }

    // 3. 유기적 펠트 보풀 텍스처 (결정론적 패턴으로 깔끔하게 밀도 표현)
    let seed = 1337;
    const nextN = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < 16000; i++) {
      const x = nextN() * 512;
      const y = nextN() * 512;
      const bright = nextN() > 0.48;
      ctx.fillStyle = bright ? 'rgba(255, 196, 196, 0.032)' : 'rgba(16, 0, 2, 0.085)';
      ctx.fillRect(x, y, 1.5, 1.5);
    }

    // 4. 카지노 테이블 인셋 골드 핀스트라이프 + 모서리 장식
    ctx.strokeStyle = 'rgba(232, 196, 118, 0.34)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(18, 18, 476, 476);
    ctx.strokeStyle = 'rgba(232, 196, 118, 0.16)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(25, 25, 462, 462);

    // 5. 원목 테두리 바로 안쪽 앰비언트 오클루전(깊이감 그림자)
    const drawEdgeAO = (x0, y0, x1, y1, rx, ry, rw, rh) => {
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, 'rgba(14, 0, 2, 0.58)');
      g.addColorStop(0.5, 'rgba(14, 0, 2, 0.18)');
      g.addColorStop(1, 'rgba(14, 0, 2, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(rx, ry, rw, rh);
    };
    drawEdgeAO(0, 0, 0, 34, 0, 0, 512, 34);
    drawEdgeAO(0, 512, 0, 478, 0, 478, 512, 34);
    drawEdgeAO(0, 0, 34, 0, 0, 0, 34, 512);
    drawEdgeAO(512, 0, 478, 0, 478, 0, 34, 512);

    const mapTex = new THREE.CanvasTexture(c);
    mapTex.anisotropy = 4;
    if (THREE.sRGBEncoding) mapTex.encoding = THREE.sRGBEncoding;

    // 미세 펠트 범프맵
    const bc = document.createElement('canvas');
    bc.width = 256;
    bc.height = 256;
    const bctx = bc.getContext('2d');
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 6500; i++) {
      const x = nextN() * 256;
      const y = nextN() * 256;
      const v = Math.floor(105 + nextN() * 52);
      bctx.fillStyle = `rgb(${v},${v},${v})`;
      bctx.fillRect(x, y, 2, 2);
    }
    const bumpTex = new THREE.CanvasTexture(bc);
    bumpTex.wrapS = THREE.RepeatWrapping;
    bumpTex.wrapT = THREE.RepeatWrapping;
    bumpTex.repeat.set(4, 3);

    return { mapTex, bumpTex };
  }

  // 프리미엄 512x512 월넛/마호가니 원목 나뭇결 텍스처 + 범프맵
  function _createWalnutWoodTextures(THREE) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');

    const bc = document.createElement('canvas');
    bc.width = 512;
    bc.height = 512;
    const bctx = bc.getContext('2d');

    // 깊은 오일드 아메리칸 월넛 베이스 그라데이션 (테두리·하단 보관함 전 영역 묵직하고 찐한 동일 톤)
    const base = ctx.createLinearGradient(0, 0, 512, 0);
    base.addColorStop(0, '#270f05');
    base.addColorStop(0.35, '#341507');
    base.addColorStop(0.68, '#291005');
    base.addColorStop(1, '#1e0b03');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 512, 512);

    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, 512, 512);

    // 자연스러운 사인파 왜곡 나이테 나뭇결 레이어 (뿌연 밝은 선 제거, 깊이 있는 원목 결)
    let seed = 4242;
    const nextN = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let y = 0; y < 512; y += 2) {
      const wave = Math.sin(y * 0.045) * 14 + Math.sin(y * 0.13) * 4;
      const ring = Math.sin((y + wave) * 0.24);
      const alpha = 0.08 + Math.abs(ring) * 0.18;
      ctx.strokeStyle = ring > 0 ? `rgba(76, 33, 12, ${alpha})` : `rgba(8, 2, 0, ${alpha + 0.16})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let x = 0; x <= 512; x += 32) {
        const dy = Math.sin(x * 0.015 + y * 0.02) * 3.5 + Math.cos(x * 0.04 - y * 0.01) * 1.6;
        if (x === 0) ctx.moveTo(x, y + dy);
        else ctx.lineTo(x, y + dy);
      }
      ctx.stroke();

      const bv = Math.floor(128 + ring * 26);
      bctx.strokeStyle = `rgb(${bv},${bv},${bv})`;
      bctx.lineWidth = 2;
      bctx.beginPath();
      for (let x = 0; x <= 512; x += 32) {
        const dy = Math.sin(x * 0.015 + y * 0.02) * 3.5;
        if (x === 0) bctx.moveTo(x, y + dy);
        else bctx.lineTo(x, y + dy);
      }
      bctx.stroke();
    }

    // 미세 목재 도관(기공) 스트로크
    for (let i = 0; i < 1100; i++) {
      const x = nextN() * 512;
      const y = nextN() * 512;
      const len = 10 + nextN() * 34;
      ctx.fillStyle = nextN() > 0.28 ? 'rgba(8, 2, 0, 0.42)' : 'rgba(84, 38, 15, 0.14)';
      ctx.fillRect(x, y, len, 1.3);
      bctx.fillStyle = 'rgba(64,64,64,0.48)';
      bctx.fillRect(x, y, len, 1.3);
    }

    // 무광 오일 마감 음영 (뿌연 흰 하이라이트 완전 차단)
    const gloss = ctx.createLinearGradient(0, 0, 0, 512);
    gloss.addColorStop(0, 'rgba(0, 0, 0, 0.04)');
    gloss.addColorStop(0.5, 'rgba(0, 0, 0, 0.08)');
    gloss.addColorStop(1, 'rgba(0, 0, 0, 0.16)');
    ctx.fillStyle = gloss;
    ctx.fillRect(0, 0, 512, 512);

    const mapTex = new THREE.CanvasTexture(c);
    mapTex.wrapS = THREE.RepeatWrapping;
    mapTex.wrapT = THREE.RepeatWrapping;
    mapTex.anisotropy = 4;
    if (THREE.sRGBEncoding) mapTex.encoding = THREE.sRGBEncoding;

    const bumpTex = new THREE.CanvasTexture(bc);
    bumpTex.wrapS = THREE.RepeatWrapping;
    bumpTex.wrapT = THREE.RepeatWrapping;

    return { mapTex, bumpTex };
  }

  // 프리미엄 512x256 새들 가죽 스티치 다이스 컵 텍스처
  function _createBasketTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#5a2d15');
    grad.addColorStop(0.2, '#6f381b');
    grad.addColorStop(0.75, '#4c230f');
    grad.addColorStop(1, '#311508');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);

    // 가죽 페블 텍스처
    let seed = 9182;
    const nextN = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < 4200; i++) {
      const x = nextN() * 512;
      const y = nextN() * 256;
      ctx.fillStyle = nextN() > 0.5 ? 'rgba(255,214,168,0.055)' : 'rgba(18,7,2,0.12)';
      ctx.fillRect(x, y, 2.5, 2.5);
    }

    // 상·하단 고급 새들 스티치 라인
    ctx.strokeStyle = 'rgba(234, 198, 128, 0.72)';
    ctx.lineWidth = 3;
    ctx.setLineDash([9, 7]);
    ctx.beginPath(); ctx.moveTo(0, 26); ctx.lineTo(512, 26); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 224); ctx.lineTo(512, 224); ctx.stroke();
    ctx.setLineDash([]);

    // 세로 가죽 절개선
    for (let x = 0; x < 512; x += 128) {
      ctx.fillStyle = 'rgba(18, 7, 2, 0.32)';
      ctx.fillRect(x, 0, 3, 256);
      ctx.fillStyle = 'rgba(255, 210, 155, 0.12)';
      ctx.fillRect(x + 3, 0, 2, 256);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(2, 1);
    tex.anisotropy = 4;
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // 프리미엄 256x256 다이스 컵 내부 딥 버건디 스웨이드 텍스처 (sRGB 정교 보정)
  function _createCupInteriorTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(128, 128, 18, 128, 128, 128);
    g.addColorStop(0, '#541217');
    g.addColorStop(0.62, '#3a0b0f');
    g.addColorStop(0.90, '#230508');
    g.addColorStop(1, '#120203');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);

    let seed = 7731;
    const nextN = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < 4200; i++) {
      const x = nextN() * 256;
      const y = nextN() * 256;
      ctx.fillStyle = nextN() > 0.5 ? 'rgba(255, 190, 190, 0.030)' : 'rgba(12, 0, 2, 0.09)';
      ctx.fillRect(x, y, 1.6, 1.6);
    }

    // 컵 내부 바닥 미세 원형 스티치 링
    ctx.strokeStyle = 'rgba(218, 180, 104, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(128, 128, 96, 0, Math.PI * 2);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // 프리미엄 256x256 하단 3D 원목 보관함 음각 나무 포켓 텍스처 (테두리 월넛과 동일 색감 + 깊은 내부 그림자)
  function _createSlotPadTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 168);
    g.addColorStop(0, '#180903');
    g.addColorStop(0.58, '#0e0401');
    g.addColorStop(1, '#040100');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);

    // 테두리와 통일된 오일드 월넛 나뭇결 (음각 내부라 매우 어둡고 묵직하게)
    let seed = 5519;
    const nextN = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let y = 0; y < 256; y += 2) {
      const wave = Math.sin(y * 0.07) * 6;
      const ring = Math.sin((y + wave) * 0.28);
      ctx.strokeStyle = ring > 0 ? 'rgba(54, 22, 9, 0.24)' : 'rgba(2, 0, 0, 0.56)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y + Math.sin(y * 0.05) * 3);
      ctx.stroke();
    }
    for (let i = 0; i < 650; i++) {
      const x = nextN() * 256;
      const y = nextN() * 256;
      const len = 8 + nextN() * 22;
      ctx.fillStyle = nextN() > 0.30 ? 'rgba(2, 0, 0, 0.55)' : 'rgba(64, 26, 10, 0.16)';
      ctx.fillRect(x, y, len, 1.1);
    }

    // 음각 포켓 깊은 내측 그림자 (4면 턱에 의한 강한 차폐 음영)
    const drawInShadow = (x0, y0, x1, y1, rx, ry, rw, rh, peakAlpha) => {
      const sg = ctx.createLinearGradient(x0, y0, x1, y1);
      sg.addColorStop(0, `rgba(0, 0, 0, ${peakAlpha})`);
      sg.addColorStop(0.48, `rgba(0, 0, 0, ${(peakAlpha * 0.62).toFixed(2)})`);
      sg.addColorStop(0.82, `rgba(0, 0, 0, ${(peakAlpha * 0.24).toFixed(2)})`);
      sg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = sg;
      ctx.fillRect(rx, ry, rw, rh);
    };
    drawInShadow(0, 0, 0, 68, 0, 0, 256, 68, 0.94);
    drawInShadow(0, 256, 0, 176, 0, 176, 256, 80, 0.96);
    drawInShadow(0, 0, 64, 0, 0, 0, 64, 256, 0.92);
    drawInShadow(256, 0, 180, 0, 180, 0, 76, 256, 0.96);

    // 내부 바닥 깊이를 강조하는 어두운 반구형 음영
    const innerAo = ctx.createRadialGradient(128, 128, 22, 128, 128, 145);
    innerAo.addColorStop(0, 'rgba(0, 0, 0, 0.28)');
    innerAo.addColorStop(0.68, 'rgba(0, 0, 0, 0.52)');
    innerAo.addColorStop(1, 'rgba(0, 0, 0, 0.78)');
    ctx.fillStyle = innerAo;
    ctx.fillRect(0, 0, 256, 256);

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // 부드러운 원형 그림자 디스크 텍스처 (Orthographic 쇼케이스 & 보관함 3D 입체감용)
  function _createSoftShadowTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
    g.addColorStop(0, 'rgba(3, 1, 0, 0.68)');
    g.addColorStop(0.55, 'rgba(3, 1, 0, 0.36)');
    g.addColorStop(1, 'rgba(3, 1, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    return tex;
  }

  function _createRoundedDiceGeometry(THREE) {
    const segs = 5;
    const geo = new THREE.BoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE, segs, segs, segs);
    const pos = geo.attributes.position;
    const norm = geo.attributes.normal;
    const inner = DIE_HALF - DIE_CORNER_R;

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const cx = Math.max(-inner, Math.min(inner, vx));
      const cy = Math.max(-inner, Math.min(inner, vy));
      const cz = Math.max(-inner, Math.min(inner, vz));
      const dx = vx - cx;
      const dy = vy - cy;
      const dz = vz - cz;
      const len = Math.hypot(dx, dy, dz);
      if (len > 1e-6) {
        const nx = dx / len;
        const ny = dy / len;
        const nz = dz / len;
        pos.setXYZ(i, cx + nx * DIE_CORNER_R, cy + ny * DIE_CORNER_R, cz + nz * DIE_CORNER_R);
        norm.setXYZ(i, nx, ny, nz);
      }
    }
    pos.needsUpdate = true;
    norm.needsUpdate = true;
    return geo;
  }

  /* ═══════════════════════════════════════════════════════════════
     3D 물리 시뮬레이터 생성 (Rapier3D WASM 우선 -> _FallbackPhysicsWorld)
     ═══════════════════════════════════════════════════════════════ */
  function _createSimWorld(diceIndices, initStates, isPourMode) {
    const R = (typeof window !== 'undefined') ? window.RAPIER : null;
    if (R && typeof R.World === 'function') {
      try {
        const world = new R.World({ x: 0, y: -26.0, z: 0 });
        const floorBody = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0, -0.4, FELT_CENTER_Z));
        world.createCollider(
          R.ColliderDesc.cuboid(FELT_HALF_W + 1.5, 0.4, FELT_D / 2 + 1.5)
            .setFriction(0.74)
            .setRestitution(0.26),
          floorBody
        );

        // 펠트 외곽 4벽 (하단 3D 원목 보관함 영역과 완벽 분리)
        const wallH = 3.0;
        const wallT = 0.5;
        const addWall = (tx, ty, tz, hx, hy, hz) => {
          const b = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(tx, ty, tz));
          world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setFriction(0.32).setRestitution(0.38), b);
        };
        addWall(FELT_HALF_W + wallT, wallH * 0.5, FELT_CENTER_Z, wallT, wallH * 0.5, FELT_D / 2 + 0.6);
        addWall(-FELT_HALF_W - wallT, wallH * 0.5, FELT_CENTER_Z, wallT, wallH * 0.5, FELT_D / 2 + 0.6);
        addWall(0, wallH * 0.5, FELT_MAX_Z + wallT, FELT_HALF_W + 0.6, wallH * 0.5, wallT);
        addWall(0, wallH * 0.5, FELT_MIN_Z - wallT, FELT_HALF_W + 0.6, wallH * 0.5, wallT);

        // 바구니 Kinematic 강체 (두꺼운 바닥 + 12각 중첩 내벽 + 상단 투명 뚜껑)
        const cupState = { x: 0, y: CUP_SHAKE_Y, z: FELT_CENTER_Z, vx: 0, vz: 0, ax: 0, az: 0 };
        const cupBody = world.createRigidBody(
          R.RigidBodyDesc.kinematicPositionBased().setTranslation(cupState.x, cupState.y, cupState.z)
        );
        const cupColliders = [];
        const addCupCol = (desc) => {
          const col = world.createCollider(desc, cupBody);
          cupColliders.push(col);
          return col;
        };
        addCupCol(R.ColliderDesc.cuboid(1.80, 0.25, 1.80).setTranslation(0, CUP_FLOOR_OFFSET - 0.25, 0).setRestitution(0.54).setFriction(0.22));
        const ceilCol = addCupCol(R.ColliderDesc.cuboid(1.85, 0.28, 1.85).setTranslation(0, CUP_CEIL_OFFSET + 0.28, 0).setRestitution(0.42).setFriction(0.15));
        const segs = 12;
        const wallThickHalf = 0.32;
        const ringR = CUP_INNER_R + wallThickHalf;
        for (let s = 0; s < segs; s++) {
          const ang = (s / segs) * Math.PI * 2;
          const wx = Math.cos(ang) * ringR;
          const wz = Math.sin(ang) * ringR;
          const q = _quatFromEulerXYZ(0, -ang, 0);
          addCupCol(
            R.ColliderDesc.cuboid(wallThickHalf, 1.25, 0.66)
              .setTranslation(wx, 0.14, wz)
              .setRotation(q)
              .setRestitution(0.55)
              .setFriction(0.20)
          );
        }

        const dieBodies = {};
        const lastVel = {};
        const linDamp = isPourMode ? 0.34 : 0.08;
        const angDamp = isPourMode ? 0.42 : 0.06;
        const dieRest = isPourMode ? 0.28 : 0.56;
        const dieFric = isPourMode ? 0.54 : 0.24;

        diceIndices.forEach((idx, rank) => {
          const st = initStates && initStates[idx];
          const ang = (rank / Math.max(1, diceIndices.length)) * Math.PI * 2;
          const rad = diceIndices.length > 1 ? 0.74 : 0;
          const baseQ = getRestQuatForFace((idx % 6) + 1, (rank - 2) * 0.36);
          const bd = R.RigidBodyDesc.dynamic()
            .setTranslation(
              st ? st.x : Math.cos(ang) * rad,
              st ? st.y : CUP_SHAKE_Y + CUP_FLOOR_OFFSET + DIE_HALF + 0.01,
              st ? st.z : FELT_CENTER_Z + Math.sin(ang) * rad
            )
            .setLinearDamping(linDamp)
            .setAngularDamping(angDamp)
            .setCcdEnabled(true);
          bd.setRotation(st ? { x: st.qx, y: st.qy, z: st.qz, w: st.qw } : baseQ);
          const body = world.createRigidBody(bd);
          if (st) {
            body.setLinvel({ x: st.vx || 0, y: st.vy || 0, z: st.vz || 0 }, true);
            body.setAngvel({ x: st.wx || 0, y: st.wy || 0, z: st.wz || 0 }, true);
          } else {
            body.setLinvel({ x: 0, y: 0, z: 0 }, true);
            body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          }
          world.createCollider(
            R.ColliderDesc.cuboid(DIE_HALF, DIE_HALF, DIE_HALF).setFriction(dieFric).setRestitution(dieRest).setDensity(1.35),
            body
          );
          dieBodies[idx] = body;
          lastVel[idx] = { x: 0, y: 0, z: 0 };
        });

        let cupActive = !isPourMode;
        if (isPourMode) {
          cupColliders.forEach(c => c.setSensor(true));
          cupBody.setNextKinematicTranslation({ x: -18, y: 18, z: -18 });
        }

        return {
          isRapier: true,
          setCup(x, y, z, vx, vz, active) {
            const nvx = vx || 0;
            const nvz = vz || 0;
            cupState.ax = Math.max(-180, Math.min(180, (nvx - cupState.vx) * 60));
            cupState.az = Math.max(-180, Math.min(180, (nvz - cupState.vz) * 60));
            cupState.x = x;
            cupState.y = y;
            cupState.z = z;
            cupState.vx = nvx;
            cupState.vz = nvz;
            if (active === false && cupActive) {
              cupActive = false;
              cupColliders.forEach(c => c.setSensor(true));
              cupBody.setNextKinematicTranslation({ x: -18, y: 18, z: -18 });
              return;
            }
            if (active !== false && !cupActive) {
              cupActive = true;
              cupColliders.forEach(c => c.setSensor(false));
            }
            if (cupActive) {
              if (ceilCol) ceilCol.setSensor(false);
              cupBody.setNextKinematicTranslation({ x, y, z });
            }
          },
          applyPourImpulse(throwVx, throwVz, pourDir) {
            const keys = Object.keys(dieBodies);
            const pdx = (pourDir && typeof pourDir.x === 'number') ? pourDir.x : 0.35;
            const pdz = (pourDir && typeof pourDir.z === 'number') ? pourDir.z : 0.94;
            const perpX = -pdz;
            const perpZ = pdx;
            const spdHint = Math.min(2.2, Math.hypot(throwVx || 0, throwVz || 0) * 0.25);

            keys.forEach((k, rank) => {
              const b = dieBodies[k];
              const spread = (rank - (keys.length - 1) / 2) * 0.62;
              const lv = b.linvel();
              const av = b.angvel();
              const forwardSpd = 3.1 + spdHint * 0.55 + _randRange(-0.4, 0.7);
              const pourVx = pdx * forwardSpd + perpX * spread;
              const pourVz = pdz * forwardSpd + perpZ * spread;
              b.setLinvel({
                x: lv.x * 0.15 + pourVx + _randRange(-0.55, 0.55),
                y: 0.45 + _rand() * 0.45,
                z: lv.z * 0.15 + pourVz + _randRange(-0.55, 0.55)
              }, true);
              b.setAngvel({
                x: av.x * 0.4 + _randRange(-18, 18) + pdz * 9.0,
                y: av.y * 0.4 + _randRange(-14, 14),
                z: av.z * 0.4 + _randRange(-18, 18) - pdx * 9.0 - spread * 2.0
              }, true);
            });
          },
          constrainCupPourStep(cupPose, exitedMap) {
            Object.keys(dieBodies).forEach((k) => {
              const b = dieBodies[k];
              const t = b.translation();
              const v = b.linvel();
              const res = _enforceCupPourConstraint(t, v, Number(k), cupPose, exitedMap);
              if (res) {
                b.setTranslation(res.pos, true);
                b.setLinvel(res.vel, true);
              }
            });
          },
          step() {
            const keys = Object.keys(dieBodies);
            const minY = cupState.y + CUP_FLOOR_OFFSET + DIE_HALF;
            const maxY = cupState.y + CUP_CEIL_OFFSET - DIE_HALF;
            const cupSpd = cupActive ? Math.hypot(cupState.vx, cupState.vz) : 0;
            const cupAcc = cupActive ? Math.hypot(cupState.ax, cupState.az) : 0;
            const isCupMoving = cupActive && (cupSpd > 0.5 || cupAcc > 10.0);

            // 바구니가 실제로 움직일 때만 활발한 3D 교반(튀어오름·소용돌이·회전) 부여, 정지 시 부드럽게 안착
            if (cupActive) {
              const agitate = isCupMoving ? Math.min(1.6, cupSpd / 9.5 + cupAcc / 85) : 0;

              for (let i = 0; i < keys.length; i++) {
                const b = dieBodies[keys[i]];
                const t = b.translation();
                const v = b.linvel();
                const av = b.angvel();

                let nvx = v.x - cupState.ax * 0.0011;
                let nvy = v.y;
                let nvz = v.z - cupState.az * 0.0011;
                let awx = av.x, awy = av.y, awz = av.z;

                if (isCupMoving) {
                  if (t.y <= minY + 0.14) {
                    const kick = 1.2 + agitate * 3.1 + _rand() * (1.4 + agitate * 1.6);
                    nvy = Math.max(nvy, kick);
                    nvx += (cupState.vx - v.x) * 0.25 + _randRange(-2.6, 2.6) * (0.45 + agitate * 0.7);
                    nvz += (cupState.vz - v.z) * 0.25 + _randRange(-2.6, 2.6) * (0.45 + agitate * 0.7);
                    awx += _randRange(-14, 14) * (0.6 + agitate * 0.6);
                    awy += _randRange(-12, 12) * (0.5 + agitate * 0.5);
                    awz += _randRange(-14, 14) * (0.6 + agitate * 0.6);
                  }
                } else if (t.y <= minY + 0.08) {
                  nvx *= 0.76;
                  nvz *= 0.76;
                  awx *= 0.72;
                  awy *= 0.72;
                  awz *= 0.72;
                  if (Math.hypot(nvx, nvz) < 0.08) { nvx = 0; nvz = 0; }
                  if (Math.hypot(awx, awy, awz) < 0.16) { awx = 0; awy = 0; awz = 0; }
                  if (Math.abs(nvy) < 0.35 && t.y <= minY + 0.03) nvy = 0;
                }

                const cl = _clampSpeed(nvx, nvy, nvz, 15.5);
                const cw = _clampSpeed(awx, awy, awz, 28);
                b.setLinvel({ x: cl[0], y: cl[1], z: cl[2] }, true);
                b.setAngvel({ x: cw[0], y: cw[1], z: cw[2] }, true);
              }
            }

            world.step();

            const hits = [];
            for (let i = 0; i < keys.length; i++) {
              const k = keys[i];
              const b = dieBodies[k];
              let t = b.translation();
              let v = b.linvel();

              // 흔드는 동안 상단 투명 막 + 원통 벽 강제 구속 (바구니 밖 탈출 0%)
              if (cupActive) {
                let tx = t.x, ty = t.y, tz = t.z;
                let vx = v.x, vy = v.y, vz = v.z;
                let clamped = false;

                const dx = tx - cupState.x;
                const dz = tz - cupState.z;
                const dist = Math.hypot(dx, dz);
                if (dist > CUP_MAX_DIE_R && dist > 1e-4) {
                  const nx = dx / dist, nz = dz / dist;
                  tx = cupState.x + nx * CUP_MAX_DIE_R;
                  tz = cupState.z + nz * CUP_MAX_DIE_R;
                  const vn = (vx - cupState.vx) * nx + (vz - cupState.vz) * nz;
                  if (vn > 0) {
                    vx -= 1.52 * vn * nx;
                    vz -= 1.52 * vn * nz;
                    if (isCupMoving) {
                      const av = b.angvel();
                      b.setAngvel({
                        x: av.x + nz * vn * 1.8 + _randRange(-5, 5),
                        y: av.y + _randRange(-4, 4),
                        z: av.z - nx * vn * 1.8 + _randRange(-5, 5)
                      }, true);
                    }
                  }
                  clamped = true;
                }
                if (ty < minY) {
                  ty = minY;
                  vy = isCupMoving ? Math.max(Math.abs(vy) * 0.45, 0.9) : 0;
                  clamped = true;
                } else if (ty > maxY) {
                  ty = maxY;
                  vy = -Math.max(1.0, Math.abs(vy) * 0.45);
                  clamped = true;
                }
                if (clamped) {
                  b.setTranslation({ x: tx, y: ty, z: tz }, true);
                  const cl = _clampSpeed(vx, vy, vz, 15.5);
                  b.setLinvel({ x: cl[0], y: cl[1], z: cl[2] }, true);
                  t = { x: tx, y: ty, z: tz };
                  v = { x: cl[0], y: cl[1], z: cl[2] };
                }
              }

              const pv = lastVel[k];
              const dv = Math.hypot(v.x - pv.x, v.y - pv.y, v.z - pv.z);
              if (dv > 2.2) {
                const nearWall = Math.abs(t.x) > FELT_HALF_W - 0.85 || t.z < FELT_MIN_Z + 0.85 || t.z > FELT_MAX_Z - 0.85;
                const surf = cupActive ? 'wood' : (nearWall ? 'wood' : (t.y <= DIE_HALF + 0.14 ? 'felt' : 'dice'));
                hits.push({ vel: Math.min(1, dv / 13), surface: surf });
              }
              lastVel[k] = { x: v.x, y: v.y, z: v.z };
            }
            return hits;
          },
          getState(idx) {
            const b = dieBodies[idx];
            if (!b) return null;
            const t = b.translation();
            const r = b.rotation();
            const lv = b.linvel();
            const av = b.angvel();
            return {
              x: t.x, y: t.y, z: t.z,
              qx: r.x, qy: r.y, qz: r.z, qw: r.w,
              vx: lv.x, vy: lv.y, vz: lv.z,
              wx: av.x, wy: av.y, wz: av.z
            };
          },
          isAllSleeping() {
            const keys = Object.keys(dieBodies);
            for (let i = 0; i < keys.length; i++) {
              const b = dieBodies[keys[i]];
              const t = b.translation();
              const lv = b.linvel();
              const av = b.angvel();
              const lin = Math.hypot(lv.x, lv.y, lv.z);
              const ang = Math.hypot(av.x, av.y, av.z);
              if (t.y > DIE_HALF + 0.08 || lin > 0.22 || ang > 0.34) return false;
            }
            return true;
          },
          nudgeCockedDice() {
            Object.keys(dieBodies).forEach((k) => {
              const b = dieBodies[k];
              const r = b.rotation();
              const { dot } = readTopFaceFromQuat(r.x, r.y, r.z, r.w);
              if (dot < 0.96) {
                b.setLinvel({ x: _randRange(-1.2, 1.2), y: 2.6, z: _randRange(-1.2, 1.2) }, true);
                b.setAngvel({ x: _randRange(-10, 10), y: 0, z: _randRange(-10, 10) }, true);
              }
            });
          },
          free() {
            try { world.free(); } catch (_) {}
          }
        };
      } catch (e) {
        console.warn('[YachtDice3D] Rapier3D 초기화 실패, 내장 3D 강체 엔진 사용:', e);
      }
    }

    const fb = new _FallbackPhysicsWorld(diceIndices, initStates);
    if (isPourMode) fb.setCup(0, 6, FELT_CENTER_Z, 0, 0, false);
    return {
      isRapier: false,
      setCup(x, y, z, vx, vz, active) { fb.setCup(x, y, z, vx, vz, active); },
      applyPourImpulse(throwVx, throwVz, pourDir) {
        const keys = Object.keys(fb.bodies);
        const pdx = (pourDir && typeof pourDir.x === 'number') ? pourDir.x : 0.35;
        const pdz = (pourDir && typeof pourDir.z === 'number') ? pourDir.z : 0.94;
        const perpX = -pdz;
        const perpZ = pdx;
        const spdHint = Math.min(2.2, Math.hypot(throwVx || 0, throwVz || 0) * 0.25);

        keys.forEach((k, rank) => {
          const b = fb.bodies[k];
          const spread = (rank - (keys.length - 1) / 2) * 0.62;
          const forwardSpd = 3.1 + spdHint * 0.55 + _randRange(-0.4, 0.7);
          const pourVx = pdx * forwardSpd + perpX * spread;
          const pourVz = pdz * forwardSpd + perpZ * spread;
          b.vx = b.vx * 0.15 + pourVx + _randRange(-0.55, 0.55);
          b.vy = 0.45 + _rand() * 0.45;
          b.vz = b.vz * 0.15 + pourVz + _randRange(-0.55, 0.55);
          b.wx = b.wx * 0.4 + _randRange(-18, 18) + pdz * 9.0;
          b.wy = b.wy * 0.4 + _randRange(-14, 14);
          b.wz = b.wz * 0.4 + _randRange(-18, 18) - pdx * 9.0 - spread * 2.0;
        });
      },
      constrainCupPourStep(cupPose, exitedMap) {
        Object.keys(fb.bodies).forEach((k) => {
          const b = fb.bodies[k];
          const res = _enforceCupPourConstraint(
            { x: b.x, y: b.y, z: b.z },
            { x: b.vx, y: b.vy, z: b.vz },
            Number(k),
            cupPose,
            exitedMap
          );
          if (res) {
            b.x = res.pos.x; b.y = res.pos.y; b.z = res.pos.z;
            b.vx = res.vel.x; b.vy = res.vel.y; b.vz = res.vel.z;
          }
        });
      },
      step() { return fb.step(1 / 60); },
      getState(idx) { return fb.getState(idx); },
      isAllSleeping() { return fb.isAllSleeping(); },
      nudgeCockedDice() { fb.nudgeCockedDice(); },
      free() {}
    };
  }

  /* ═══════════════════════════════════════════════════════════════
     메인 3D 무대 컨트롤러 (createStage)
     ═══════════════════════════════════════════════════════════════ */
  function createStage(canvasEl) {
    const THREE = (typeof window !== 'undefined') ? window.THREE : null;
    if (!canvasEl || !THREE) return null;

    let renderer = null;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: canvasEl,
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance'
      });
    } catch (_) {
      return null;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.autoClear = false;
    if (THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;

    // ── Pass 1: 원근감 3D 테이블·바구니·물리 굴림 씬 ──
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#221007').convertSRGBToLinear();

    const perspCam = new THREE.PerspectiveCamera(36.5, STAGE_ASPECT, 0.1, 60);
    perspCam.up.set(0, 0, -1);
    perspCam.position.set(CAM_POS.x, CAM_POS.y, CAM_POS.z);
    perspCam.lookAt(CAM_TARGET.x, CAM_TARGET.y, CAM_TARGET.z);

    // ── Pass 2: 직교 투영(Orthographic) 윗면 전용 쇼케이스 & 3D 원목 보관함 씬 ──
    const overlayScene = new THREE.Scene();
    const orthoCam = new THREE.OrthographicCamera(
      -VIEW_HALF_W, VIEW_HALF_W,
      VIEW_HALF_H, -VIEW_HALF_H,
      0.1, 40
    );
    orthoCam.up.set(0, 0, -1);
    orthoCam.position.set(0, 12.8, 0);
    orthoCam.lookAt(0, 0, 0);

    // Pass 1 조명 (카지노 테이블 따뜻한 상단 스포트 + 깊은 음영 대비, 플라스틱 글레어 억제)
    scene.add(new THREE.AmbientLight('#f8fafc', 0.48));
    scene.add(new THREE.HemisphereLight('#fff8ea', '#24080a', 0.40));

    const dirLight = new THREE.DirectionalLight('#fffaf0', 0.88);
    dirLight.position.set(2.4, 15.0, 2.8);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 28;
    dirLight.shadow.camera.left = -5.5;
    dirLight.shadow.camera.right = 5.5;
    dirLight.shadow.camera.top = 5.5;
    dirLight.shadow.camera.bottom = -5.5;
    dirLight.shadow.bias = -0.0008;
    scene.add(dirLight);

    const rimLight = new THREE.DirectionalLight('#fde68a', 0.16);
    rimLight.position.set(-4.5, 8.0, -4.0);
    scene.add(rimLight);

    // Pass 3: 바구니가 하단 보관함 위를 지나갈 때 항상 보관 주사위보다 위쪽에 그려지도록 하는 전용 씬
    const cupTopScene = new THREE.Scene();
    cupTopScene.add(new THREE.AmbientLight('#f8fafc', 0.48));
    cupTopScene.add(new THREE.HemisphereLight('#fff8ea', '#24080a', 0.40));
    const topDirLight = new THREE.DirectionalLight('#fffaf0', 0.88);
    topDirLight.position.set(2.4, 15.0, 2.8);
    cupTopScene.add(topDirLight);
    const topRimLight = new THREE.DirectionalLight('#fde68a', 0.16);
    topRimLight.position.set(-4.5, 8.0, -4.0);
    cupTopScene.add(topRimLight);

    // Pass 2 (직교 쇼케이스/보관함) 조명 (눈금 반사 번짐 없이 선명한 윗면 대비)
    overlayScene.add(new THREE.AmbientLight('#ffffff', 0.84));
    const ovLight = new THREE.DirectionalLight('#fffef8', 0.34);
    ovLight.position.set(1.2, 14.0, 1.8);
    overlayScene.add(ovLight);

    const disposables = [];

    // 1. 프리미엄 카지노 크림슨 레드 펠트 바닥
    const { mapTex: feltTex, bumpTex: feltBump } = _createCasinoFeltTextures(THREE);
    disposables.push(feltTex, feltBump);
    const feltGeo = new THREE.PlaneGeometry(FELT_W + 0.12, FELT_D + 0.12);
    const feltMat = new THREE.MeshStandardMaterial({
      map: feltTex,
      bumpMap: feltBump,
      bumpScale: 0.028,
      roughness: 0.96,
      metalness: 0.0
    });
    const feltMesh = new THREE.Mesh(feltGeo, feltMat);
    feltMesh.rotation.x = -Math.PI / 2;
    feltMesh.position.set(0, 0, FELT_CENTER_Z);
    feltMesh.receiveShadow = true;
    scene.add(feltMesh);
    disposables.push(feltGeo, feltMat);

    // 2. 고급 오일드 월넛 원목 외곽 테두리 (끝부분만 슬림하게 보이도록 배치) + 황동 인레이 트림
    const { mapTex: woodTex, bumpTex: woodBump } = _createWalnutWoodTextures(THREE);
    disposables.push(woodTex, woodBump);
    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      bumpMap: woodBump,
      bumpScale: 0.040,
      roughness: 0.94,
      metalness: 0.0
    });
    const darkWoodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      bumpMap: woodBump,
      bumpScale: 0.040,
      roughness: 0.94,
      metalness: 0.0
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#c89c48').convertSRGBToLinear(),
      roughness: 0.36,
      metalness: 0.58
    });
    disposables.push(woodMat, darkWoodMat, brassMat);

    const addBox = (w, h, d, px, py, pz, mat, castShadow = true) => {
      const g = new THREE.BoxGeometry(w, h, d);
      const m = new THREE.Mesh(g, mat);
      m.position.set(px, py, pz);
      m.castShadow = castShadow;
      m.receiveShadow = true;
      scene.add(m);
      disposables.push(g);
      return m;
    };

    const rimH = 0.72;
    const rimT = 0.70;
    // 상·좌·우 슬림 원목 테두리 (안쪽 끝부분만 화면 가장자리에 깔끔히 노출)
    addBox(FELT_W + rimT * 2, rimH, rimT, 0, rimH * 0.42, FELT_MIN_Z - rimT * 0.5, woodMat);
    addBox(rimT, rimH, FELT_D + 2.6, -FELT_HALF_W - rimT * 0.5, rimH * 0.42, 0.2, woodMat);
    addBox(rimT, rimH, FELT_D + 2.6, FELT_HALF_W + rimT * 0.5, rimH * 0.42, 0.2, woodMat);

    // 펠트 ↔ 하단 5칸 보관함 구분 원목 레일 & 황동 인레이 라인
    addBox(FELT_W + 0.1, 0.28, 0.22, 0, 0.10, DOCK_DIVIDER_Z, woodMat);
    addBox(FELT_W + 0.02, 0.04, 0.055, 0, 0.245, FELT_MAX_Z + 0.025, brassMat, false);
    addBox(FELT_W + 0.02, 0.04, 0.055, 0, 0.245, FELT_MIN_Z - 0.02, brassMat, false);
    addBox(0.055, 0.04, FELT_D + 0.06, -FELT_HALF_W - 0.02, 0.245, FELT_CENTER_Z, brassMat, false);
    addBox(0.055, 0.04, FELT_D + 0.06, FELT_HALF_W + 0.02, 0.245, FELT_CENTER_Z, brassMat, false);

    // 3. 하단 일체형 3D 5칸 원목 주사위 보관함 도크 (나무색 음각 포켓 · 노란 테두리 제거 · 원근 보정으로 0.000px 정중앙 일치 + 바구니 아래층 배치)
    addBox(FELT_W + rimT * 2, 0.24, 2.35, 0, 0.05, DOCK_Z + 0.10, darkWoodMat, false);
    // 하단 마감 원목 립 (트레이 상·하 여백 완벽 대칭)
    addBox(FELT_W + rimT * 2, 0.28, 0.26, 0, 0.10, 4.10, woodMat, false);

    const slotPadTex = _createSlotPadTexture(THREE);
    const slotInnerMat = new THREE.MeshStandardMaterial({
      map: slotPadTex,
      roughness: 0.80,
      metalness: 0.02
    });
    const slotBevelMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      bumpMap: woodBump,
      bumpScale: 0.038,
      roughness: 0.94,
      metalness: 0.0
    });
    const slotRecessMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#030100').convertSRGBToLinear(),
      roughness: 0.88,
      metalness: 0.02
    });
    disposables.push(slotPadTex, slotInnerMat, slotBevelMat, slotRecessMat);

    const dockBevelGeo = new THREE.PlaneGeometry(DOCK_MOLD_OUTER, DOCK_MOLD_OUTER);
    const dockRecessGeo = new THREE.PlaneGeometry(DOCK_SLOT_SIZE, DOCK_SLOT_SIZE);
    const dockPadGeo = new THREE.PlaneGeometry(DOCK_VELVET_SIZE, DOCK_VELVET_SIZE);
    disposables.push(dockBevelGeo, dockRecessGeo, dockPadGeo);

    // 3D 씬(y = 0.175~0.185)에 배치하면서도 원근 스케일 역보정으로 직교 씬 주사위와 0.000px 정중앙 일치
    const kPerspAtY = (yPos) => (CAM_POS.y - yPos) / CAM_POS.y;
    for (let s = 0; s < 5; s++) {
      const sx = (s - 2) * DOCK_SLOT_STEP;

      const k1 = kPerspAtY(0.174);
      const bezelMesh = new THREE.Mesh(dockBevelGeo, slotBevelMat);
      bezelMesh.rotation.x = -Math.PI / 2;
      bezelMesh.position.set(sx * k1, 0.174, DOCK_Z * k1);
      bezelMesh.scale.set(k1, k1, 1);
      bezelMesh.receiveShadow = true;
      scene.add(bezelMesh);

      const k2 = kPerspAtY(0.180);
      const recessMesh = new THREE.Mesh(dockRecessGeo, slotRecessMat);
      recessMesh.rotation.x = -Math.PI / 2;
      recessMesh.position.set(sx * k2, 0.180, DOCK_Z * k2);
      recessMesh.scale.set(k2, k2, 1);
      recessMesh.receiveShadow = true;
      scene.add(recessMesh);

      const k3 = kPerspAtY(0.186);
      const padMesh = new THREE.Mesh(dockPadGeo, slotInnerMat);
      padMesh.rotation.x = -Math.PI / 2;
      padMesh.position.set(sx * k3, 0.186, DOCK_Z * k3);
      padMesh.scale.set(k3, k3, 1);
      padMesh.receiveShadow = true;
      scene.add(padMesh);
    }

    // 4. 라운드 주사위 공유 지오메트리 & 6면 머티리얼 (물리 씬 + 직교 오버레이 씬 공용)
    const dieGeo = _createRoundedDiceGeometry(THREE);
    disposables.push(dieGeo);
    const faceOrderForMaterials = [3, 4, 1, 6, 2, 5]; // +X,-X,+Y,-Y,+Z,-Z
    const diceMats = faceOrderForMaterials.map(v => {
      const tex = _createFaceTexture(THREE, v);
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0.02 });
      disposables.push(tex, mat);
      return mat;
    });

    const diceMeshes = [];
    const overlayDiceMeshes = [];
    const overlayShadows = [];
    const softShadowTex = _createSoftShadowTexture(THREE);
    const softShadowGeo = new THREE.PlaneGeometry(1.18, 1.18);
    disposables.push(softShadowTex, softShadowGeo);

    for (let i = 0; i < 5; i++) {
      const mesh = new THREE.Mesh(dieGeo, diceMats);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { dieIndex: i };
      scene.add(mesh);
      diceMeshes.push(mesh);

      const ovMesh = new THREE.Mesh(dieGeo, diceMats);
      ovMesh.visible = false;
      ovMesh.userData = { dieIndex: i };
      overlayScene.add(ovMesh);
      overlayDiceMeshes.push(ovMesh);

      const shMat = new THREE.MeshBasicMaterial({ map: softShadowTex, transparent: true, opacity: 0.72, depthWrite: false });
      disposables.push(shMat);
      const shMesh = new THREE.Mesh(softShadowGeo, shMat);
      shMesh.rotation.x = -Math.PI / 2;
      shMesh.visible = false;
      overlayScene.add(shMesh);
      overlayShadows.push(shMesh);
    }

    // 5. 프리미엄 가죽 스티치 & 황동 3D 다이스 바구니
    const cupGroup = new THREE.Group();
    const cupTex = _createBasketTexture(THREE);
    const cupInnerTex = _createCupInteriorTexture(THREE);
    disposables.push(cupTex, cupInnerTex);

    const outerCupGeo = new THREE.CylinderGeometry(CUP_TOP_R, CUP_BOT_R, CUP_H, 36, 1, true);
    const outerCupMat = new THREE.MeshStandardMaterial({ map: cupTex, roughness: 0.56, metalness: 0.05 });
    const outerCupMesh = new THREE.Mesh(outerCupGeo, outerCupMat);
    outerCupMesh.castShadow = true;
    outerCupMesh.receiveShadow = true;
    cupGroup.add(outerCupMesh);

    const innerCupGeo = new THREE.CylinderGeometry(CUP_TOP_R - 0.08, CUP_BOT_R - 0.07, CUP_H - 0.04, 36, 1, true);
    const innerCupMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#2d080c').convertSRGBToLinear(),
      roughness: 0.96,
      metalness: 0.0,
      side: THREE.BackSide
    });
    const innerCupMesh = new THREE.Mesh(innerCupGeo, innerCupMat);
    cupGroup.add(innerCupMesh);

    const botInnerGeo = new THREE.CircleGeometry(CUP_BOT_R - 0.06, 32);
    const botInnerMat = new THREE.MeshStandardMaterial({
      map: cupInnerTex,
      roughness: 0.96,
      metalness: 0.0
    });
    const botInnerMesh = new THREE.Mesh(botInnerGeo, botInnerMat);
    botInnerMesh.rotation.x = -Math.PI / 2;
    botInnerMesh.position.y = CUP_FLOOR_OFFSET;
    botInnerMesh.receiveShadow = true;
    cupGroup.add(botInnerMesh);

    const botOuterGeo = new THREE.CircleGeometry(CUP_BOT_R, 32);
    const botOuterMesh = new THREE.Mesh(botOuterGeo, outerCupMat);
    botOuterMesh.rotation.x = Math.PI / 2;
    botOuterMesh.position.y = -CUP_H * 0.5;
    cupGroup.add(botOuterMesh);

    // 상단 두툼한 월넛 가죽 림 + 황동 장식 링
    const rimTorusGeo = new THREE.TorusGeometry(CUP_TOP_R - 0.03, 0.11, 14, 36);
    const rimTorusMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.54, metalness: 0.05 });
    const rimTorus = new THREE.Mesh(rimTorusGeo, rimTorusMat);
    rimTorus.rotation.x = Math.PI / 2;
    rimTorus.position.y = CUP_H * 0.5;
    rimTorus.castShadow = true;
    cupGroup.add(rimTorus);

    const topBrassGeo = new THREE.TorusGeometry(CUP_TOP_R + 0.01, 0.035, 10, 36);
    const topBrass = new THREE.Mesh(topBrassGeo, brassMat);
    topBrass.rotation.x = Math.PI / 2;
    topBrass.position.y = CUP_H * 0.5 - 0.11;
    cupGroup.add(topBrass);

    const botBrassGeo = new THREE.TorusGeometry(CUP_BOT_R + 0.05, 0.045, 10, 36);
    const botBrass = new THREE.Mesh(botBrassGeo, brassMat);
    botBrass.rotation.x = Math.PI / 2;
    botBrass.position.y = -CUP_H * 0.42;
    cupGroup.add(botBrass);

    disposables.push(
      outerCupGeo, outerCupMat, innerCupGeo, innerCupMat,
      botInnerGeo, botInnerMat, botOuterGeo, rimTorusGeo, rimTorusMat,
      topBrassGeo, botBrassGeo
    );
    scene.add(cupGroup);

    // ── 상태 변수 ──
    let phase = 'IDLE_IN_CUP'; // IDLE_IN_CUP | SHAKING | POURING | SHOWCASE
    let keptMask = [false, false, false, false, false];
    let keeperSlots = [null, null, null, null, null];
    let currentValues = [1, 2, 3, 4, 5];

    let shakeSim = null;
    let cupTarget = { x: 0, z: FELT_CENTER_Z, vx: 0, vz: 0 };
    let cupCurrent = { x: 0, y: CUP_SHAKE_Y, z: FELT_CENTER_Z, rotX: 0, rotZ: 0 };

    let pourAnim = null;
    // 각 주사위(0..4) 독립 3D 오버레이 트윈 (쇼케이스 진입·보관함 쏙 들어가기·꺼내기 모두 부드럽게 동시 처리)
    let dieTweens = [null, null, null, null, null];
    let showcaseReadyCb = null;

    let rafId = null;
    let lastFrameMs = performance.now();
    let isDestroyed = false;

    let lastW = 0;
    let lastH = 0;
    let currentOrthoHalfW = VIEW_HALF_W;
    let currentOrthoHalfH = VIEW_HALF_H;

    const _renderFrame = () => {
      // 바구니가 하단 보관함(담는 곳) 경계/위쪽으로 지나갈 때는 보관된 주사위·보관함 틀보다도 항상 위에 그려지도록 최상단 패스(Pass 3)로 이동
      const promoteCupOverDock = cupGroup.visible && (cupGroup.position.z + 2.65 > DOCK_DIVIDER_Z);
      const promotedDice = [];
      if (promoteCupOverDock) {
        scene.remove(cupGroup);
        cupTopScene.add(cupGroup);
        for (let i = 0; i < diceMeshes.length; i++) {
          if (diceMeshes[i].visible) {
            scene.remove(diceMeshes[i]);
            cupTopScene.add(diceMeshes[i]);
            promotedDice.push(diceMeshes[i]);
          }
        }
      }
      renderer.clear();
      renderer.render(scene, perspCam);
      renderer.clearDepth();
      renderer.render(overlayScene, orthoCam);
      if (promoteCupOverDock) {
        renderer.clearDepth();
        renderer.render(cupTopScene, perspCam);
        cupTopScene.remove(cupGroup);
        scene.add(cupGroup);
        for (let i = 0; i < promotedDice.length; i++) {
          cupTopScene.remove(promotedDice[i]);
          scene.add(promotedDice[i]);
        }
      }
    };

    const resize = () => {
      if (isDestroyed || !canvasEl.parentElement) return;
      const rect = canvasEl.parentElement.getBoundingClientRect();
      const w = Math.max(120, Math.floor(rect.width));
      const h = Math.max(120, Math.floor(rect.height));
      if (lastW !== w || lastH !== h) {
        lastW = w;
        lastH = h;
        renderer.setSize(w, h, false);
        const aspect = w / h;

        // PC/모바일 어떤 종횡비에서도 y=0 평면에서 perspCam과 orthoCam이 1:1 정확히 일치하도록 계산
        const reqHalfH = Math.max(VIEW_HALF_H, VIEW_HALF_W / Math.max(0.65, aspect));
        const reqHalfW = reqHalfH * aspect;
        currentOrthoHalfH = reqHalfH;
        currentOrthoHalfW = reqHalfW;

        perspCam.aspect = aspect;
        perspCam.fov = (2 * Math.atan(reqHalfH / CAM_POS.y) * 180) / Math.PI;
        perspCam.updateProjectionMatrix();

        orthoCam.left = -reqHalfW;
        orthoCam.right = reqHalfW;
        orthoCam.top = reqHalfH;
        orthoCam.bottom = -reqHalfH;
        orthoCam.updateProjectionMatrix();

        _renderFrame();
      }
    };

    const resizeObs = (typeof ResizeObserver !== 'undefined')
      ? new ResizeObserver(resize)
      : null;
    if (resizeObs && canvasEl.parentElement) resizeObs.observe(canvasEl.parentElement);
    window.addEventListener('resize', resize);
    resize();

    function _syncKeeperSlotGlow() {
      // 사용자 요청: 주사위 보관 칸 노란 테두리 없음 (깔끔한 나무 몰드 유지)
    }

    function _resolveSlotIndex(dieIdx, providedSlots) {
      if (Array.isArray(providedSlots) && typeof providedSlots[dieIdx] === 'number') {
        return providedSlots[dieIdx];
      }
      if (typeof keeperSlots[dieIdx] === 'number') {
        return keeperSlots[dieIdx];
      }
      const used = new Set();
      for (let i = 0; i < 5; i++) {
        if (keptMask[i] && typeof keeperSlots[i] === 'number') used.add(keeperSlots[i]);
      }
      for (let s = 0; s < 5; s++) {
        if (!used.has(s)) return s;
      }
      return dieIdx;
    }

    function _syncKeeperSlotsArray(kept, providedSlots) {
      keptMask = [...kept];
      if (Array.isArray(providedSlots)) {
        keeperSlots = providedSlots.map(v => (typeof v === 'number' ? v : null));
      } else {
        for (let i = 0; i < 5; i++) {
          if (!keptMask[i]) keeperSlots[i] = null;
          else if (typeof keeperSlots[i] !== 'number') keeperSlots[i] = _resolveSlotIndex(i, null);
        }
      }
      _syncKeeperSlotGlow();
    }

    function _getDockTargetForSlot(slotIdx, faceVal) {
      const sx = (slotIdx - 2) * DOCK_SLOT_STEP;
      return {
        pos: { x: sx, y: 1.45, z: DOCK_Z },
        q: getShowcaseQuatForFace(faceVal || 1, CAM_POS, CAM_TARGET),
        scale: 1.44
      };
    }

    function _computeShowcaseTargets(kept, values) {
      const active = [];
      for (let i = 0; i < 5; i++) {
        if (!kept[i]) active.push(i);
      }
      active.sort((a, b) => (values[a] - values[b]) || (a - b));

      const count = active.length;
      // 넓은 펠트 폭(8.32) 중앙에 큼직하고 간격 여유 있게 가로 일직선 정렬
      const spreadX = Math.min(1.56, 7.35 / Math.max(1, count));
      const targets = {};

      active.forEach((dieIdx, rank) => {
        const pos = {
          x: (rank - (count - 1) / 2) * spreadX,
          y: 3.2,
          z: FELT_CENTER_Z
        };
        const q = getShowcaseQuatForFace(values[dieIdx] || 1, CAM_POS, CAM_TARGET);
        targets[dieIdx] = { pos, q, scale: 1.54, rank };
      });
      return { active, targets };
    }

    function _placeOverlayDieImmediate(idx, pos, q, scale) {
      const m = overlayDiceMeshes[idx];
      const sh = overlayShadows[idx];
      m.visible = true;
      m.position.set(pos.x, pos.y, pos.z);
      m.quaternion.set(q.x, q.y, q.z, q.w);
      m.scale.setScalar(scale);
      if (sh) {
        sh.visible = true;
        // 보관함(pos.z >= DOCK_DIVIDER_Z) 안으로 내려갈수록 그림자가 정중앙 틀 안쪽으로 수렴해 쏙 들어간 입체감 형성
        const dockBlend = Math.max(0, Math.min(1, (pos.z - 1.2) / (DOCK_Z - 1.2)));
        const elev = Math.max(0, pos.y - 1.45);
        const offX = (1 - dockBlend) * (0.08 + elev * 0.03) + dockBlend * 0.012;
        const offZ = (1 - dockBlend) * (0.10 + elev * 0.04) + dockBlend * 0.014;
        sh.position.set(pos.x + offX, 0.42, pos.z + offZ);
        sh.scale.setScalar(scale * ((1 - dockBlend) * (0.95 + elev * 0.04) + dockBlend * 0.90));
        sh.material.opacity = Math.max(0.32, 0.62 - elev * 0.06);
      }
    }

    function _startOverlayTween(idx, target, durationMs, delayMs, arcLift, soundOrder) {
      const m = overlayDiceMeshes[idx];
      const startPos = m.visible
        ? { x: m.position.x, y: m.position.y, z: m.position.z }
        : { x: target.pos.x, y: target.pos.y, z: target.pos.z };
      const startQ = m.visible
        ? { x: m.quaternion.x, y: m.quaternion.y, z: m.quaternion.z, w: m.quaternion.w }
        : { ...target.q };
      const startScale = m.visible ? m.scale.x : target.scale;

      m.visible = true;
      if (overlayShadows[idx]) overlayShadows[idx].visible = true;

      dieTweens[idx] = {
        startTime: performance.now(),
        delayMs: delayMs || 0,
        durationMs: durationMs || 320,
        arcLift: arcLift || 0.35,
        startPos,
        startQ,
        startScale,
        targetPos: target.pos,
        targetQ: target.q,
        targetScale: target.scale,
        soundOrder: (typeof soundOrder === 'number') ? soundOrder : -1,
        soundPlayed: false,
        done: false
      };
    }

    function _applyDiePose(idx, st) {
      const m = diceMeshes[idx];
      if (!m || !st) return;
      m.position.set(st.x, st.y, st.z);
      m.quaternion.set(st.qx, st.qy, st.qz, st.qw);
    }

    function _syncKeptDiceOnDock(animate) {
      for (let i = 0; i < 5; i++) {
        if (keptMask[i]) {
          diceMeshes[i].visible = false;
          const sIdx = _resolveSlotIndex(i, keeperSlots);
          keeperSlots[i] = sIdx;
          const dockT = _getDockTargetForSlot(sIdx, currentValues[i]);
          if (animate && overlayDiceMeshes[i].visible) {
            _startOverlayTween(i, dockT, 310, 0, 0.42, -1);
          } else {
            dieTweens[i] = null;
            _placeOverlayDieImmediate(i, dockT.pos, dockT.q, dockT.scale);
          }
        }
      }
      _syncKeeperSlotGlow();
    }

    function _layoutIdleCup(kept, values, providedSlots) {
      currentValues = [...values];
      _syncKeeperSlotsArray(kept, providedSlots);

      const active = [];
      for (let i = 0; i < 5; i++) {
        if (keptMask[i]) {
          diceMeshes[i].visible = false;
        } else {
          active.push(i);
          diceMeshes[i].visible = true;
          overlayDiceMeshes[i].visible = false;
          if (overlayShadows[i]) overlayShadows[i].visible = false;
          dieTweens[i] = null;
        }
      }
      _syncKeptDiceOnDock(false);

      cupGroup.visible = true;
      cupCurrent = { x: 0, y: CUP_SHAKE_Y, z: FELT_CENTER_Z, rotX: 0, rotZ: 0 };
      cupGroup.position.set(cupCurrent.x, cupCurrent.y, cupCurrent.z);
      cupGroup.rotation.set(0, 0, 0);
      cupGroup.scale.set(1, 1, 1);

      const offsets = [
        [-0.68, -0.46],
        [0.64, -0.48],
        [0.0, 0.04],
        [-0.64, 0.56],
        [0.66, 0.52]
      ];
      const floorY = cupCurrent.y + CUP_FLOOR_OFFSET + DIE_HALF + 0.01;
      active.forEach((idx, rank) => {
        const off = offsets[rank % offsets.length];
        const q = getRestQuatForFace(currentValues[idx] || (idx + 1), (rank - 2) * 0.36);
        diceMeshes[idx].position.set(
          cupCurrent.x + off[0],
          floorY,
          cupCurrent.z + off[1]
        );
        diceMeshes[idx].quaternion.set(q.x, q.y, q.z, q.w);
        diceMeshes[idx].scale.set(1, 1, 1);
      });
    }

    const _projV = new THREE.Vector3();
    function _beginShowcase(kept, values, onShowcaseReady, fromPour, providedSlots) {
      phase = 'SHOWCASE';
      cupGroup.visible = false;
      currentValues = [...values];
      _syncKeeperSlotsArray(kept, providedSlots);

      const { active, targets } = _computeShowcaseTargets(keptMask, currentValues);

      // 1) 미보관 주사위 -> Orthographic 윗면 전용 레이어로 부드럽게 인계 & 가로 일직선 정렬
      active.forEach((idx, order) => {
        const physMesh = diceMeshes[idx];
        const ovMesh = overlayDiceMeshes[idx];

        if (fromPour && physMesh.visible) {
          // 원근 씬의 안착 픽셀 좌표를 직교 씬 좌표로 정확히 투영해 끊김 0으로 전환
          _projV.copy(physMesh.position).project(perspCam);
          const ox = _projV.x * currentOrthoHalfW;
          const oz = -_projV.y * currentOrthoHalfH;
          const q = { x: physMesh.quaternion.x, y: physMesh.quaternion.y, z: physMesh.quaternion.z, w: physMesh.quaternion.w };
          _placeOverlayDieImmediate(idx, { x: ox, y: 1.0, z: oz }, q, 1.02);
        } else if (!ovMesh.visible) {
          _placeOverlayDieImmediate(idx, targets[idx].pos, targets[idx].q, targets[idx].scale);
        }
        physMesh.visible = false;
        _startOverlayTween(
          idx,
          targets[idx],
          fromPour ? 480 : 300,
          fromPour ? order * 42 : 0,
          fromPour ? 0.50 : 0.25,
          fromPour ? order : -1
        );
      });

      // 2) 보관된 주사위 -> 하단 3D 원목 슬롯으로 쏙 들어가는 애니메이션 (이미 슬롯에 있으면 유지)
      for (let i = 0; i < 5; i++) {
        if (!keptMask[i]) continue;
        diceMeshes[i].visible = false;
        const sIdx = _resolveSlotIndex(i, keeperSlots);
        keeperSlots[i] = sIdx;
        const dockT = _getDockTargetForSlot(sIdx, currentValues[i]);
        if (overlayDiceMeshes[i].visible) {
          const curM = overlayDiceMeshes[i];
          const dist = Math.hypot(curM.position.x - dockT.pos.x, curM.position.z - dockT.pos.z);
          if (dist > 0.04) {
            _startOverlayTween(i, dockT, 310, 0, 0.48, -1);
          } else {
            dieTweens[i] = null;
            _placeOverlayDieImmediate(i, dockT.pos, dockT.q, dockT.scale);
          }
        } else {
          dieTweens[i] = null;
          _placeOverlayDieImmediate(i, dockT.pos, dockT.q, dockT.scale);
        }
      }
      _syncKeeperSlotGlow();

      showcaseReadyCb = typeof onShowcaseReady === 'function' ? onShowcaseReady : null;
      if (showcaseReadyCb && active.length === 0) {
        const cb = showcaseReadyCb;
        showcaseReadyCb = null;
        cb();
      }
    }

    function _playPourSequence(frames, impacts, kept, values, cupStartPose, onComplete, pourDir, providedSlots) {
      phase = 'POURING';
      currentValues = [...values];
      _syncKeeperSlotsArray(kept, providedSlots);

      for (let i = 0; i < 5; i++) {
        if (keptMask[i]) {
          diceMeshes[i].visible = false;
        } else {
          diceMeshes[i].visible = true;
          diceMeshes[i].scale.set(1, 1, 1);
          overlayDiceMeshes[i].visible = false;
          if (overlayShadows[i]) overlayShadows[i].visible = false;
          dieTweens[i] = null;
        }
      }
      _syncKeptDiceOnDock(false);

      cupGroup.visible = true;
      const pdx = pourDir && typeof pourDir.x === 'number' ? pourDir.x : 0.35;
      const pdz = pourDir && typeof pourDir.z === 'number' ? pourDir.z : 0.94;
      const plen = Math.hypot(pdx, pdz) || 1;
      pourAnim = {
        startTime: performance.now(),
        frames,
        impacts,
        nextImpactIdx: 0,
        durationMs: Math.max(580, (frames.length - 1) * (1000 / 30)),
        settleHoldMs: 200,
        cupStart: cupStartPose || { ...cupCurrent },
        pourDir: { x: pdx / plen, z: pdz / plen },
        transitionStarted: false,
        onComplete
      };

      if (typeof Sound !== 'undefined' && Sound.playDicePour) {
        Sound.playDicePour();
      }
    }

    // ── 메인 렌더 & 애니메이션 루프 ──
    const qA = new THREE.Quaternion();
    const qB = new THREE.Quaternion();
    const vA = new THREE.Vector3();
    const vB = new THREE.Vector3();

    const tick = () => {
      if (isDestroyed) return;
      rafId = requestAnimationFrame(tick);
      const now = performance.now();
      const dt = Math.min(0.035, Math.max(0.004, (now - lastFrameMs) / 1000));
      lastFrameMs = now;

      if (phase === 'SHAKING' && shakeSim) {
        const prevX = cupCurrent.x;
        const prevZ = cupCurrent.z;
        // 빠르고 경쾌한 바구니 추종 (정지 상태에서 미세 잔류 오차 0으로 스냅)
        const distToTarget = Math.hypot(cupTarget.x - cupCurrent.x, cupTarget.z - cupCurrent.z);
        const isAtRestTarget = distToTarget < 0.0025 && Math.hypot(cupTarget.vx, cupTarget.vz) < 0.05;
        let vx = 0;
        let vz = 0;
        if (isAtRestTarget) {
          cupCurrent.x = cupTarget.x;
          cupCurrent.z = cupTarget.z;
        } else {
          const rawDx = (cupTarget.x - cupCurrent.x) * Math.min(1, dt * 22);
          const rawDz = (cupTarget.z - cupCurrent.z) * Math.min(1, dt * 22);
          const stepLen = Math.hypot(rawDx, rawDz);
          const maxStep = 0.56;
          const stepScale = stepLen > maxStep ? (maxStep / stepLen) : 1;
          cupCurrent.x = Math.max(-2.05, Math.min(2.05, cupCurrent.x + rawDx * stepScale));
          cupCurrent.z = Math.max(FELT_MIN_Z + 2.02, Math.min(FELT_MAX_Z - 2.02, cupCurrent.z + rawDz * stepScale));
          vx = (cupCurrent.x - prevX) / dt;
          vz = (cupCurrent.z - prevZ) / dt;
        }
        cupCurrent.y += (CUP_SHAKE_Y - cupCurrent.y) * Math.min(1, dt * 14);

        cupCurrent.rotZ = Math.max(-0.15, Math.min(0.15, -vx * 0.012));
        cupCurrent.rotX = Math.max(-0.15, Math.min(0.15, vz * 0.012));

        cupGroup.visible = true;
        cupGroup.position.set(cupCurrent.x, cupCurrent.y, cupCurrent.z);
        cupGroup.rotation.set(cupCurrent.rotX, 0, cupCurrent.rotZ);
        cupGroup.scale.set(1, 1, 1);

        shakeSim.setCup(cupCurrent.x, cupCurrent.y, cupCurrent.z, vx, vz, true);
        const hits = shakeSim.step();
        if (hits.length > 0 && Math.hypot(vx, vz) > 0.5 && typeof Sound !== 'undefined' && Sound.playDiceRattle) {
          const speedRatio = Math.min(1, Math.hypot(vx, vz) / 14 + 0.35);
          Sound.playDiceRattle(speedRatio);
        }

        for (let i = 0; i < 5; i++) {
          if (keptMask[i]) continue;
          const st = shakeSim.getState(i);
          if (st) _applyDiePose(i, st);
        }
      } else if (phase === 'POURING' && pourAnim) {
        const elapsed = Math.max(0, now - pourAnim.startTime);

        // 1) 바구니가 살짝 들리며 뒤로 빠지고 기울어 주사위가 열린 입구로만 쏟아지는 연출 (560ms)
        const cupPose = _computeCupPourPose(elapsed, pourAnim.cupStart, pourAnim.pourDir);
        if (cupPose.visible) {
          cupGroup.visible = true;
          cupGroup.scale.set(1, 1, 1);
          cupGroup.position.set(cupPose.px, cupPose.py, cupPose.pz);
          cupGroup.rotation.set(cupPose.rx, 0, cupPose.rz);
        } else {
          cupGroup.visible = false;
        }

        // 2) 물리 충돌음 재생
        const elapsedSec = elapsed / 1000;
        while (
          pourAnim.nextImpactIdx < pourAnim.impacts.length &&
          pourAnim.impacts[pourAnim.nextImpactIdx].t <= elapsedSec
        ) {
          const imp = pourAnim.impacts[pourAnim.nextImpactIdx++];
          if (typeof Sound !== 'undefined' && Sound.playDiceHit) {
            Sound.playDiceHit(imp.vel, imp.surface);
          }
        }

        // 3) 30fps 물리 키프레임 -> Slerp 보간
        const frames = pourAnim.frames;
        const floatIdx = Math.min(frames.length - 1, elapsedSec * 30);
        const f0 = Math.floor(floatIdx);
        const f1 = Math.min(frames.length - 1, f0 + 1);
        const alpha = floatIdx - f0;

        const pose0 = frames[f0] || {};
        const pose1 = frames[f1] || pose0;
        Object.keys(pose0).forEach((k) => {
          const idx = Number(k);
          const p0 = pose0[k];
          const p1 = pose1[k] || p0;
          if (!p0 || keptMask[idx]) return;
          vA.set(p0[0], p0[1], p0[2]);
          vB.set(p1[0], p1[1], p1[2]);
          vA.lerp(vB, alpha);
          qA.set(p0[3], p0[4], p0[5], p0[6]);
          qB.set(p1[3], p1[4], p1[5], p1[6]);
          qA.slerp(qB, alpha);
          diceMeshes[idx].position.copy(vA);
          diceMeshes[idx].quaternion.copy(qA);
        });

        // 4) 정지 후 Orthographic 윗면 전용 가로 일직선 쇼케이스로 전환
        if (!pourAnim.transitionStarted && elapsed >= pourAnim.durationMs + pourAnim.settleHoldMs) {
          pourAnim.transitionStarted = true;
          const cb = pourAnim.onComplete;
          pourAnim = null;
          _beginShowcase(keptMask, currentValues, cb, true, keeperSlots);
        }
      }

      // ── 직교 오버레이 3D 주사위 트윈 업데이트 (쇼케이스 정렬 + 3D 보관함 쏙 들어가기/꺼내기) ──
      let anyShowcaseTweenRunning = false;
      for (let i = 0; i < 5; i++) {
        const tw = dieTweens[i];
        if (!tw || tw.done) continue;
        const elapsed = Math.max(0, now - tw.startTime);
        const rawT = Math.max(0, Math.min(1, (elapsed - tw.delayMs) / tw.durationMs));

        if (rawT > 0.05 && tw.soundOrder >= 0 && !tw.soundPlayed) {
          tw.soundPlayed = true;
          if (typeof Sound !== 'undefined' && Sound.playDiceAlign) {
            Sound.playDiceAlign(tw.soundOrder);
          }
        }

        // 부드러운 cubic ease-out + 살짝 탄성 있는 쏙 안착 스케일
        const ease = 1 - Math.pow(1 - rawT, 3);
        vA.set(tw.startPos.x, tw.startPos.y, tw.startPos.z);
        vB.set(tw.targetPos.x, tw.targetPos.y, tw.targetPos.z);
        vA.lerp(vB, ease);
        const arc = Math.sin(rawT * Math.PI) * tw.arcLift;
        vA.y += arc;

        qA.set(tw.startQ.x, tw.startQ.y, tw.startQ.z, tw.startQ.w);
        qB.set(tw.targetQ.x, tw.targetQ.y, tw.targetQ.z, tw.targetQ.w);
        qA.slerp(qB, ease);

        const baseScale = tw.startScale + (tw.targetScale - tw.startScale) * ease;
        const popScale = baseScale + Math.sin(rawT * Math.PI) * 0.14;

        _placeOverlayDieImmediate(i, { x: vA.x, y: vA.y, z: vA.z }, { x: qA.x, y: qA.y, z: qA.z, w: qA.w }, popScale);

        if (rawT < 1) {
          if (!keptMask[i]) anyShowcaseTweenRunning = true;
        } else {
          tw.done = true;
          _placeOverlayDieImmediate(i, tw.targetPos, tw.targetQ, tw.targetScale);
        }
      }

      if (phase === 'SHOWCASE' && showcaseReadyCb && !anyShowcaseTweenRunning) {
        const cb = showcaseReadyCb;
        showcaseReadyCb = null;
        cb();
      }

      _renderFrame();
    };

    rafId = requestAnimationFrame(tick);

    /* ── 외부 컨트롤 메서드 ── */
    return {
      getPhase() { return phase; },

      setTurnStart(kept, values, providedSlots) {
        if (shakeSim) { shakeSim.free(); shakeSim = null; }
        pourAnim = null;
        showcaseReadyCb = null;
        dieTweens = [null, null, null, null, null];
        phase = 'IDLE_IN_CUP';
        _layoutIdleCup(kept, values, providedSlots);
      },

      startShake(kept, values, providedSlots) {
        if (shakeSim) { shakeSim.free(); shakeSim = null; }
        pourAnim = null;
        showcaseReadyCb = null;
        phase = 'SHAKING';
        currentValues = [...(values || currentValues)];
        _syncKeeperSlotsArray(kept, providedSlots);

        cupTarget = { x: 0, z: FELT_CENTER_Z, vx: 0, vz: 0 };
        cupCurrent = { x: 0, y: CUP_SHAKE_Y, z: FELT_CENTER_Z, rotX: 0, rotZ: 0 };

        const activeIndices = [];
        const initStates = {};
        const floorY = CUP_SHAKE_Y + CUP_FLOOR_OFFSET + DIE_HALF + 0.008;
        const offsets = [
          [-0.68, -0.46],
          [0.64, -0.48],
          [0.0, 0.04],
          [-0.64, 0.56],
          [0.66, 0.52]
        ];
        for (let i = 0; i < 5; i++) {
          if (keptMask[i]) {
            diceMeshes[i].visible = false;
          } else {
            diceMeshes[i].visible = true;
            diceMeshes[i].scale.set(1, 1, 1);
            overlayDiceMeshes[i].visible = false;
            if (overlayShadows[i]) overlayShadows[i].visible = false;
            dieTweens[i] = null;

            activeIndices.push(i);
            const rank = activeIndices.length - 1;
            const off = offsets[rank % offsets.length];
            const restQ = getRestQuatForFace(currentValues[i] || (i + 1), (rank - 2) * 0.36);
            // 사용자가 움직이기 전까지는 제자리 정지 상태로 대기 (누르고만 있어도 흔들리지 않음)
            initStates[i] = {
              x: off[0],
              y: floorY,
              z: FELT_CENTER_Z + off[1],
              qx: restQ.x, qy: restQ.y, qz: restQ.z, qw: restQ.w,
              vx: 0, vy: 0, vz: 0,
              wx: 0, wy: 0, wz: 0
            };
            _applyDiePose(i, initStates[i]);
          }
        }
        _syncKeptDiceOnDock(false);
        shakeSim = _createSimWorld(activeIndices, initStates, false);
      },

      setCupDragTarget(nx, nz, vx, vz) {
        // nx, nz ∈ [-1, 1] -> 펠트 플레이 영역 내 넓은 반경으로 경쾌하게 흔들기
        cupTarget.x = Math.max(-2.05, Math.min(2.05, (nx || 0) * 1.95));
        cupTarget.z = Math.max(FELT_MIN_Z + 2.02, Math.min(FELT_MAX_Z - 2.02, FELT_CENTER_Z + (nz || 0) * 1.02));
        cupTarget.vx = Math.max(-22, Math.min(22, vx || 0));
        cupTarget.vz = Math.max(-22, Math.min(22, vz || 0));
      },

      releaseAndSimulatePour(kept, throwVx, throwVz, onComplete, providedSlots) {
        _syncKeeperSlotsArray(kept, providedSlots);
        const activeIndices = [];
        const snapStates = {};
        for (let i = 0; i < 5; i++) {
          if (!keptMask[i]) {
            activeIndices.push(i);
            const st = shakeSim ? shakeSim.getState(i) : null;
            if (st) {
              snapStates[i] = st;
            } else {
              const rq = _randomUniformQuat();
              const m = diceMeshes[i];
              snapStates[i] = {
                x: m.position.x,
                y: Math.max(CUP_SHAKE_Y + CUP_FLOOR_OFFSET + DIE_HALF + 0.15, m.position.y),
                z: Math.min(FELT_MAX_Z - 0.8, Math.max(FELT_MIN_Z + 0.8, m.position.z)),
                qx: rq.x, qy: rq.y, qz: rq.z, qw: rq.w,
                vx: _randRange(-1.5, 1.5), vy: 0, vz: _randRange(-1.5, 1.5),
                wx: _randRange(-14, 14), wy: _randRange(-12, 12), wz: _randRange(-14, 14)
              };
            }
          }
        }
        if (shakeSim) { shakeSim.free(); shakeSim = null; }

        const sim = _createSimWorld(activeIndices, snapStates, true);
        const clampedVx = Math.max(-8, Math.min(8, throwVx || 0));
        const clampedVz = Math.max(-8, Math.min(8, throwVz || 0));
        const pSpeed = Math.hypot(clampedVx, clampedVz);
        let pdx = pSpeed > 1.0 ? clampedVx / pSpeed : 0.35;
        let pdz = pSpeed > 1.0 ? clampedVz / pSpeed : 0.94;
        // 벽 바로 앞에서 벽 쪽으로 쏟을 때 펠트 중앙 쪽으로 자연스럽게 유도해 충분한 구름 공간 확보
        if (cupCurrent.x > FELT_HALF_W - 2.3 && pdx > 0.25) pdx = -Math.abs(pdx) * 0.5;
        if (cupCurrent.x < -FELT_HALF_W + 2.3 && pdx < -0.25) pdx = Math.abs(pdx) * 0.5;
        if (cupCurrent.z > FELT_MAX_Z - 1.9 && pdz > 0.25) pdz = -Math.abs(pdz) * 0.5;
        if (cupCurrent.z < FELT_MIN_Z + 1.9 && pdz < -0.25) pdz = Math.abs(pdz) * 0.5;
        const pdLen = Math.hypot(pdx, pdz) || 1;
        const pourDir = { x: pdx / pdLen, z: pdz / pdLen };

        sim.applyPourImpulse(clampedVx, clampedVz, pourDir);

        const cupStartSnap = { ...cupCurrent };
        const exitedMap = {};
        const frames = [];
        const impacts = [];
        let sleepStreak = 0;
        const maxSteps = 165;

        for (let step = 0; step < maxSteps; step++) {
          const hits = sim.step();
          const cupPose = _computeCupPourPose((step / 60) * 1000, cupStartSnap, pourDir);
          if (cupPose.visible && typeof sim.constrainCupPourStep === 'function') {
            sim.constrainCupPourStep(cupPose, exitedMap);
          }
          if (hits && hits.length > 0 && step > 1) {
            const tSec = Number((step / 60).toFixed(3));
            hits.forEach(h => impacts.push({ t: tSec, vel: Number(h.vel.toFixed(2)), surface: h.surface }));
          }

          if (step % 2 === 0 || step === maxSteps - 1) {
            const framePose = {};
            activeIndices.forEach((idx) => {
              const st = sim.getState(idx);
              if (st) {
                framePose[idx] = [
                  Math.round(st.x * 1000) / 1000,
                  Math.round(st.y * 1000) / 1000,
                  Math.round(st.z * 1000) / 1000,
                  Math.round(st.qx * 1000) / 1000,
                  Math.round(st.qy * 1000) / 1000,
                  Math.round(st.qz * 1000) / 1000,
                  Math.round(st.qw * 1000) / 1000
                ];
              }
            });
            frames.push(framePose);
          }

          if (step > 28 && sim.isAllSleeping()) {
            sleepStreak++;
            if (sleepStreak >= 5) break;
          } else {
            sleepStreak = 0;
          }
          if (step === 110) {
            sim.nudgeCockedDice();
          }
        }

        const finalStates = {};
        activeIndices.forEach((idx) => {
          const st = sim.getState(idx);
          if (st) finalStates[idx] = st;
        });
        sim.free();

        // 물리엔진 조작(살살 놓기/드래그 편향)으로 눈금을 유도할 수 없도록 각 주사위를 독립 1/6 공정 난수로 확정 후 궤적 회전 보정
        const targetValues = {};
        activeIndices.forEach((idx) => {
          targetValues[idx] = _rollFairDie1to6();
        });
        const settledMap = _remapPourFrames(frames, finalStates, activeIndices, targetValues);

        const mergedValues = [...currentValues];
        Object.keys(settledMap).forEach((k) => {
          mergedValues[Number(k)] = settledMap[k];
        });

        _playPourSequence(frames, impacts, keptMask, mergedValues, { ...cupCurrent }, onComplete, pourDir, keeperSlots);

        return {
          settledMap,
          pourFrames: frames,
          impactEvents: impacts.slice(0, 24),
          pourDir
        };
      },

      playRemotePour(kept, values, payload, onComplete, providedSlots) {
        if (shakeSim) { shakeSim.free(); shakeSim = null; }
        const slots = providedSlots || (payload && payload.keeperSlotOfDie) || null;
        if (payload && Array.isArray(payload.pourFrames) && payload.pourFrames.length > 1) {
          _playPourSequence(
            payload.pourFrames,
            Array.isArray(payload.impactEvents) ? payload.impactEvents : [],
            kept,
            values,
            { ...cupCurrent },
            onComplete,
            payload.pourDir || null,
            slots
          );
          return;
        }
        _beginShowcase(kept, values, onComplete, false, slots);
      },

      syncKeptState(kept, values, rollsLeft, providedSlots) {
        currentValues = [...values];
        _syncKeeperSlotsArray(kept, providedSlots);
        if (rollsLeft === 3 || phase === 'IDLE_IN_CUP') {
          _layoutIdleCup(keptMask, currentValues, keeperSlots);
          return;
        }
        if (phase === 'SHOWCASE') {
          _beginShowcase(keptMask, currentValues, null, false, keeperSlots);
        } else {
          _syncKeptDiceOnDock(false);
        }
      },

      pickShowcaseDie(clientX, clientY) {
        if (phase !== 'SHOWCASE') return null;
        const rect = canvasEl.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), orthoCam);
        // 쇼케이스 주사위 + 하단 3D 원목 보관함 속 보관 주사위 모두 클릭 토글 가능!
        const visibleMeshes = overlayDiceMeshes.filter(m => m && m.visible);
        const hits = raycaster.intersectObjects(visibleMeshes, false);
        if (hits.length > 0 && hits[0].object && hits[0].object.userData) {
          return hits[0].object.userData.dieIndex;
        }
        return null;
      },

      destroy() {
        isDestroyed = true;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (shakeSim) {
          shakeSim.free();
          shakeSim = null;
        }
        if (resizeObs) resizeObs.disconnect();
        window.removeEventListener('resize', resize);
        disposables.forEach((d) => {
          try { if (d && typeof d.dispose === 'function') d.dispose(); } catch (_) {}
        });
        try { renderer.dispose(); } catch (_) {}
      }
    };
  }

  return {
    createStage,
    rollFairDie1to6: _rollFairDie1to6,
    readTopFaceFromQuat,
    getRestQuatForFace,
    getShowcaseQuatForFace,
    _computeFaceRemapQuat,
    _remapPourFrames,
    _computeCupMinLocalY,
    _computeCupPourPose,
    _worldToCupLocal,
    _enforceCupPourConstraint,
    _FallbackPhysicsWorld,
    CONSTANTS: {
      STAGE_ASPECT,
      FELT_HALF_W,
      FELT_MIN_Z,
      FELT_MAX_Z,
      FELT_CENTER_Z,
      TRAY_HALF_W,
      TRAY_HALF_D,
      DOCK_DIVIDER_Z,
      DOCK_Z,
      DOCK_SLOT_STEP,
      DOCK_SLOT_SIZE,
      DOCK_MOLD_OUTER,
      DOCK_VELVET_SIZE,
      DIE_SIZE,
      DIE_HALF,
      CUP_MAX_DIE_R,
      CUP_FLOOR_OFFSET,
      CUP_CEIL_OFFSET,
      CUP_SHAKE_Y,
      CAM_POS,
      CAM_TARGET
    }
  };
})();

if (typeof window !== 'undefined') {
  window.YachtDice3D = YachtDice3D;
}
