/**
 * yacht-dice3d.js - 요트 다이스 리얼 3D 물리 엔진 & 프리미엄 카지노 테이블 렌더러 (v3.5.0)
 * - Three.js (r128) WebGL + Rapier3D WASM(@dimforge/rapier3d-compat) 기반 (미로드/오프라인 시 3D 강체 폴백)
 * - 완전 탑뷰 대형 펠트 테이블 + 하단 일체형 5칸 원목 3D 주사위 보관함
 * - 바구니 내부 활발한 난수 교반 물리 + 상단 투명 뚜껑/원통 강제 구속(탈출 0%)
 * - 듀얼 패스(Perspective 물리 무대 + Orthographic 정면 쇼케이스/보관함)로 정렬 시 100% 윗면만 노출 & 3D 주사위 쏙 보관 애니메이션
 */
const YachtDice3D = (() => {
  'use strict';

  // 테이블 뷰포트 (PC·모바일 동일 1.04 : 1 비율 · 트레이가 화면에 꽉 차도록 확대, 나무 배경 없음)
  const STAGE_ASPECT = 1.04;
  const VIEW_HALF_H = 4.32;
  const VIEW_HALF_W = VIEW_HALF_H * STAGE_ASPECT; // ~4.493

  // 상단 3D 5칸 블랙 플라스틱 보관함 도크 (TOP = -Z · 직교 좌표계와 1:1 정중앙 일치)
  const DOCK_DIVIDER_Z = -1.94;
  const DOCK_Z = -2.81;
  const DOCK_SLOT_STEP = 1.34;
  const DOCK_SLOT_SIZE = 1.18;
  const DOCK_MOLD_OUTER = 1.30;
  const DOCK_VELVET_SIZE = 1.14;

  // 하단 레드 천 플레이 영역 (+Z)
  const FELT_HALF_W = 3.24;
  const FELT_W = FELT_HALF_W * 2;        // 6.48
  const FELT_MIN_Z = -1.92;
  const FELT_MAX_Z = 3.16;
  const FELT_D = FELT_MAX_Z - FELT_MIN_Z; // 5.08
  const FELT_CENTER_Z = (FELT_MIN_Z + FELT_MAX_Z) / 2; // 0.62

  // 주사위 & 천 바구니 규격
  const DIE_SIZE = 0.72;
  const DIE_HALF = DIE_SIZE / 2;
  const DIE_CORNER_R = 0.072;

  const CUP_TOP_R = 1.84;
  const CUP_BOT_R = 1.50;
  const CUP_H = 1.44;
  const CUP_INNER_R = 1.38;
  const CUP_RIM_TUBE_R = 0.145;
  const CUP_MAX_DIE_R = CUP_INNER_R - DIE_HALF * 1.14;
  const CUP_FLOOR_OFFSET = -0.64;
  const CUP_CEIL_OFFSET = 0.90; // 내부 점프·구르기 여유 공간 + 상단 투명 뚜껑 구속
  const CUP_SHAKE_Y = 1.48;
  const CUP_IDLE_X = 0.84;
  const CUP_IDLE_Z = FELT_CENTER_Z + 0.08;
  const CUP_DRAG_MAX_X = 1.52;
  const CUP_DRAG_MIN_Z = FELT_MIN_Z + 1.52;
  const CUP_DRAG_MAX_Z = FELT_MAX_Z - 1.62;
  const CUP_ENTER_DURATION_MS = 230;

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
    const topRimH = CUP_H * 0.5 + CUP_RIM_TUBE_R;
    const topRimR = (CUP_TOP_R - 0.06) + CUP_RIM_TUBE_R;
    const botBaseH = -CUP_H * 0.5;
    const botBaseR = CUP_BOT_R + 0.02;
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
    const csx = (cs && typeof cs.x === 'number') ? cs.x : CUP_IDLE_X;
    const csy = (cs && typeof cs.y === 'number') ? cs.y : CUP_SHAKE_Y;
    const csz = (cs && typeof cs.z === 'number') ? cs.z : CUP_IDLE_Z;
    const crx = (cs && typeof cs.rotX === 'number') ? cs.rotX : 0;
    const crz = (cs && typeof cs.rotZ === 'number') ? cs.rotZ : 0;
    const pdx = (pd && typeof pd.x === 'number') ? pd.x : -0.76;
    const pdz = (pd && typeof pd.z === 'number') ? pd.z : 0.65;
    const maxTilt = 0.88;

    let px, py, pz, rx, rz;
    if (elapsedMs <= tiltDuration) {
      const p = Math.max(0, elapsedMs / tiltDuration);
      const s = p * p * (3 - 2 * p);
      const pull = 1.55 * (p * p);
      px = csx - pdx * pull;
      pz = csz - pdz * pull;
      rx = crx + pdz * maxTilt * s;
      rz = crz - pdx * maxTilt * s;
      py = csy + 0.72 * s;
    } else {
      const p = Math.min(1, (elapsedMs - tiltDuration) / exitDuration);
      const easeInOut = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      const easeOut = 1 - Math.pow(1 - p, 2);
      const glide = 1.55 + easeInOut * 7.5;
      const tiltBack = maxTilt * (1 - p * 0.30);
      px = csx - pdx * glide;
      pz = csz - pdz * glide;
      rx = crx + pdz * tiltBack;
      rz = crz - pdx * tiltBack;
      py = csy + 0.72 + easeOut * 1.18;
    }
    const minLocalY = _computeCupMinLocalY(rx, rz);
    const overDock = (pz - (CUP_TOP_R + 0.18)) < DOCK_DIVIDER_Z;
    const nearBorder = Math.abs(px) > (FELT_HALF_W - (CUP_TOP_R + 0.12)) || pz > (FELT_MAX_Z - (CUP_TOP_R + 0.12)) || overDock;
    const safeFloorY = overDock ? 1.02 : (nearBorder ? 0.84 : 0.22);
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
    const innerR = (CUP_BOT_R - 0.12) + tHeight * (CUP_TOP_R - CUP_BOT_R - 0.02);
    const outerR = (CUP_BOT_R + 0.06) + tHeight * (CUP_TOP_R - CUP_BOT_R + 0.14);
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
    constructor(diceIndices, initStates, initCupPose) {
      this.bodies = {};
      const cx = (initCupPose && typeof initCupPose.x === 'number') ? initCupPose.x : CUP_IDLE_X;
      const cy = (initCupPose && typeof initCupPose.y === 'number') ? initCupPose.y : CUP_SHAKE_Y;
      const cz = (initCupPose && typeof initCupPose.z === 'number') ? initCupPose.z : CUP_IDLE_Z;
      this.cup = { x: cx, y: cy, z: cz, vx: 0, vz: 0, prevVx: 0, prevVz: 0, ax: 0, az: 0, active: true };
      diceIndices.forEach((idx, rank) => {
        const st = initStates && initStates[idx];
        const ang = (rank / Math.max(1, diceIndices.length)) * Math.PI * 2;
        const rad = diceIndices.length > 1 ? 0.58 : 0;
        const baseQ = getRestQuatForFace((idx % 6) + 1, (rank - 2) * 0.36);
        this.bodies[idx] = {
          x: st ? st.x : cx + Math.cos(ang) * rad,
          y: st ? st.y : cy + CUP_FLOOR_OFFSET + DIE_HALF + 0.01,
          z: st ? st.z : cz + Math.sin(ang) * rad,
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

  // 1) 트레이 바닥 선명한 레드 우븐 천 텍스처 + 직조 범프맵 (금색 테두리 라인 없음)
  function _createRedClothTextures(THREE) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');

    const rad = ctx.createRadialGradient(270, 240, 28, 256, 256, 360);
    rad.addColorStop(0, '#b52629');
    rad.addColorStop(0.55, '#9d1b1e');
    rad.addColorStop(0.86, '#7a1215');
    rad.addColorStop(1, '#5d0d10');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, 512, 512);

    // 세밀한 직물 씨실·날실 직조 패턴
    ctx.strokeStyle = 'rgba(255, 212, 212, 0.032)';
    ctx.lineWidth = 1;
    for (let x = 0; x < 512; x += 3) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(28, 0, 2, 0.075)';
    for (let y = 0; y < 512; y += 3) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
    }

    let seed = 1337;
    const nextN = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < 18000; i++) {
      const x = nextN() * 512;
      const y = nextN() * 512;
      const bright = nextN() > 0.46;
      ctx.fillStyle = bright ? 'rgba(255, 198, 198, 0.045)' : 'rgba(26, 2, 4, 0.095)';
      ctx.fillRect(x, y, 1.6, 1.6);
    }

    // 상단 보관함 턱 아래 깊은 그림자 + 좌·우·하단 플라스틱 경사벽 주변 음영
    const drawEdgeAO = (x0, y0, x1, y1, rx, ry, rw, rh, alpha) => {
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, `rgba(18, 2, 3, ${alpha})`);
      g.addColorStop(0.45, `rgba(18, 2, 3, ${(alpha * 0.36).toFixed(2)})`);
      g.addColorStop(1, 'rgba(18, 2, 3, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(rx, ry, rw, rh);
    };
    drawEdgeAO(0, 0, 0, 62, 0, 0, 512, 62, 0.72);
    drawEdgeAO(0, 512, 0, 466, 0, 466, 512, 46, 0.50);
    drawEdgeAO(0, 0, 42, 0, 0, 0, 42, 512, 0.48);
    drawEdgeAO(512, 0, 468, 0, 468, 0, 44, 512, 0.56);

    const mapTex = new THREE.CanvasTexture(c);
    mapTex.anisotropy = 4;
    if (THREE.sRGBEncoding) mapTex.encoding = THREE.sRGBEncoding;

    // 직조 천 범프맵
    const bc = document.createElement('canvas');
    bc.width = 256;
    bc.height = 256;
    const bctx = bc.getContext('2d');
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 2) {
      for (let x = 0; x < 256; x += 2) {
        const checker = ((x + y) % 4 === 0) ? 148 : 108;
        const v = Math.max(70, Math.min(185, Math.floor(checker + (nextN() - 0.5) * 34)));
        bctx.fillStyle = `rgb(${v},${v},${v})`;
        bctx.fillRect(x, y, 2, 2);
      }
    }
    const bumpTex = new THREE.CanvasTexture(bc);
    bumpTex.wrapS = THREE.RepeatWrapping;
    bumpTex.wrapT = THREE.RepeatWrapping;
    bumpTex.repeat.set(6, 5);

    return { mapTex, bumpTex };
  }

  // 3) 검정 몰딩 플라스틱 미세 그레인 범프맵 (256x256)
  function _createBlackPlasticBumpTexture(THREE) {
    const bc = document.createElement('canvas');
    bc.width = 256;
    bc.height = 256;
    const bctx = bc.getContext('2d');
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, 256, 256);
    let seed = 4242;
    const nextN = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < 6000; i++) {
      const x = nextN() * 256;
      const y = nextN() * 256;
      const v = Math.floor(114 + nextN() * 28);
      bctx.fillStyle = `rgb(${v},${v},${v})`;
      bctx.fillRect(x, y, 1.5, 1.5);
    }
    const bumpTex = new THREE.CanvasTexture(bc);
    bumpTex.wrapS = THREE.RepeatWrapping;
    bumpTex.wrapT = THREE.RepeatWrapping;
    bumpTex.repeat.set(3, 3);
    return bumpTex;
  }

  // 4) 상단 5칸 플라스틱 보관함 포켓 바닥 텍스처 (다크 슬레이트 플라스틱 + 4면 깊은 포켓 음영)
  function _createPlasticSlotFloorTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');

    const grad = ctx.createLinearGradient(256, 0, 0, 256);
    grad.addColorStop(0, '#3e434d');
    grad.addColorStop(0.55, '#31353e');
    grad.addColorStop(1, '#24272e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    let seed = 5519;
    const nextN = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < 1800; i++) {
      const x = nextN() * 256;
      const y = nextN() * 256;
      ctx.fillStyle = nextN() > 0.5 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect(x, y, 1.6, 1.6);
    }

    const drawInShadow = (x0, y0, x1, y1, rx, ry, rw, rh, peakAlpha) => {
      const sg = ctx.createLinearGradient(x0, y0, x1, y1);
      sg.addColorStop(0, `rgba(4, 6, 10, ${peakAlpha})`);
      sg.addColorStop(0.5, `rgba(4, 6, 10, ${(peakAlpha * 0.48).toFixed(2)})`);
      sg.addColorStop(1, 'rgba(4, 6, 10, 0)');
      ctx.fillStyle = sg;
      ctx.fillRect(rx, ry, rw, rh);
    };
    drawInShadow(0, 0, 0, 48, 0, 0, 256, 48, 0.72);
    drawInShadow(0, 256, 0, 214, 0, 214, 256, 42, 0.52);
    drawInShadow(0, 0, 42, 0, 0, 0, 42, 256, 0.45);
    drawInShadow(256, 0, 206, 0, 206, 0, 50, 256, 0.68);

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // 5) 바구니 겉면 & 상단 림 검정 직물(천) 텍스처 + 직물 범프맵
  function _createBlackClothTextures(THREE) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#23262b';
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.032)';
    ctx.lineWidth = 1;
    for (let i = -512; i < 1024; i += 4) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 512, 512); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.16)';
    for (let i = -512; i < 1024; i += 4) {
      ctx.beginPath(); ctx.moveTo(i + 512, 0); ctx.lineTo(i, 512); ctx.stroke();
    }

    let seed = 9182;
    const nextN = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < 16000; i++) {
      const x = nextN() * 512;
      const y = nextN() * 512;
      ctx.fillStyle = nextN() > 0.46 ? 'rgba(64, 68, 78, 0.16)' : 'rgba(10, 12, 16, 0.24)';
      ctx.fillRect(x, y, 2, 2);
    }

    const mapTex = new THREE.CanvasTexture(c);
    mapTex.wrapS = THREE.RepeatWrapping;
    mapTex.wrapT = THREE.RepeatWrapping;
    mapTex.repeat.set(3, 2);
    mapTex.anisotropy = 4;
    if (THREE.sRGBEncoding) mapTex.encoding = THREE.sRGBEncoding;

    const bc = document.createElement('canvas');
    bc.width = 256;
    bc.height = 256;
    const bctx = bc.getContext('2d');
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 2) {
      for (let x = 0; x < 256; x += 2) {
        const weave = ((x + y) % 4 === 0) ? 162 : 96;
        const v = Math.max(60, Math.min(200, Math.floor(weave + (nextN() - 0.5) * 38)));
        bctx.fillStyle = `rgb(${v},${v},${v})`;
        bctx.fillRect(x, y, 2, 2);
      }
    }
    const bumpTex = new THREE.CanvasTexture(bc);
    bumpTex.wrapS = THREE.RepeatWrapping;
    bumpTex.wrapT = THREE.RepeatWrapping;
    bumpTex.repeat.set(5, 3);

    return { mapTex, bumpTex };
  }

  // 6) 바구니 내부(바닥 & 내벽) 선명한 빨강 직물(천) 텍스처 + 범프맵
  function _createRedClothInteriorTextures(THREE) {
    // 6-a. 내부 바닥
    const cFloor = document.createElement('canvas');
    cFloor.width = 256;
    cFloor.height = 256;
    const fctx = cFloor.getContext('2d');
    const g = fctx.createRadialGradient(128, 128, 16, 128, 128, 128);
    g.addColorStop(0, '#ba1e22');
    g.addColorStop(0.65, '#991519');
    g.addColorStop(0.92, '#6c0d10');
    g.addColorStop(1, '#4c0709');
    fctx.fillStyle = g;
    fctx.fillRect(0, 0, 256, 256);

    let seed = 7731;
    const nextN = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < 6000; i++) {
      const x = nextN() * 256;
      const y = nextN() * 256;
      fctx.fillStyle = nextN() > 0.48 ? 'rgba(255, 196, 196, 0.042)' : 'rgba(24, 2, 4, 0.11)';
      fctx.fillRect(x, y, 1.6, 1.6);
    }

    const floorTex = new THREE.CanvasTexture(cFloor);
    floorTex.anisotropy = 4;
    if (THREE.sRGBEncoding) floorTex.encoding = THREE.sRGBEncoding;

    // 6-b. 내부 곡면 벽
    const cWall = document.createElement('canvas');
    cWall.width = 512;
    cWall.height = 256;
    const wctx = cWall.getContext('2d');
    const wg = wctx.createLinearGradient(0, 0, 0, 256);
    wg.addColorStop(0, '#b81d22');
    wg.addColorStop(0.55, '#961519');
    wg.addColorStop(1, '#580a0d');
    wctx.fillStyle = wg;
    wctx.fillRect(0, 0, 512, 256);

    wctx.strokeStyle = 'rgba(255, 206, 206, 0.032)';
    wctx.lineWidth = 1;
    for (let x = 0; x < 512; x += 4) {
      wctx.beginPath(); wctx.moveTo(x, 0); wctx.lineTo(x, 256); wctx.stroke();
    }
    for (let i = 0; i < 7000; i++) {
      const x = nextN() * 512;
      const y = nextN() * 256;
      wctx.fillStyle = nextN() > 0.48 ? 'rgba(255, 190, 190, 0.04)' : 'rgba(20, 0, 2, 0.12)';
      wctx.fillRect(x, y, 2, 2);
    }
    const wallTex = new THREE.CanvasTexture(cWall);
    wallTex.wrapS = THREE.RepeatWrapping;
    wallTex.wrapT = THREE.ClampToEdgeWrapping;
    wallTex.anisotropy = 4;
    if (THREE.sRGBEncoding) wallTex.encoding = THREE.sRGBEncoding;

    // 6-c. 내부 천 범프맵
    const bc = document.createElement('canvas');
    bc.width = 256;
    bc.height = 256;
    const bctx = bc.getContext('2d');
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 2) {
      for (let x = 0; x < 256; x += 2) {
        const weave = ((x + y) % 4 === 0) ? 154 : 102;
        const v = Math.max(68, Math.min(188, Math.floor(weave + (nextN() - 0.5) * 32)));
        bctx.fillStyle = `rgb(${v},${v},${v})`;
        bctx.fillRect(x, y, 2, 2);
      }
    }
    const bumpTex = new THREE.CanvasTexture(bc);
    bumpTex.wrapS = THREE.RepeatWrapping;
    bumpTex.wrapT = THREE.RepeatWrapping;
    bumpTex.repeat.set(4, 3);

    return { floorTex, wallTex, bumpTex };
  }

  // 라운드 사각형 Path 생성 (ExtrudeGeometry 회전 시 -Z가 상단이 되도록 반시계/시계 방향 제어)
  function _createRoundedRectPath(THREE, w, d, r, cx, cy, cw) {
    const hw = w * 0.5;
    const hd = d * 0.5;
    const cr = Math.min(r, hw - 0.01, hd - 0.01);
    const path = new THREE.Path();
    if (!cw) {
      path.moveTo(cx - hw + cr, cy - hd);
      path.lineTo(cx + hw - cr, cy - hd);
      path.quadraticCurveTo(cx + hw, cy - hd, cx + hw, cy - hd + cr);
      path.lineTo(cx + hw, cy + hd - cr);
      path.quadraticCurveTo(cx + hw, cy + hd, cx + hw - cr, cy + hd);
      path.lineTo(cx - hw + cr, cy + hd);
      path.quadraticCurveTo(cx - hw, cy + hd, cx - hw, cy + hd - cr);
      path.lineTo(cx - hw, cy - hd + cr);
      path.quadraticCurveTo(cx - hw, cy - hd, cx - hw + cr, cy - hd);
    } else {
      path.moveTo(cx - hw + cr, cy - hd);
      path.quadraticCurveTo(cx - hw, cy - hd, cx - hw, cy - hd + cr);
      path.lineTo(cx - hw, cy + hd - cr);
      path.quadraticCurveTo(cx - hw, cy + hd, cx - hw + cr, cy + hd);
      path.lineTo(cx + hw - cr, cy + hd);
      path.quadraticCurveTo(cx + hw, cy + hd, cx + hw, cy + hd - cr);
      path.lineTo(cx + hw, cy - hd + cr);
      path.quadraticCurveTo(cx + hw, cy - hd, cx + hw - cr, cy - hd);
      path.lineTo(cx - hw + cr, cy - hd);
    }
    return path;
  }

  function _createRoundedRingGeo(THREE, outerW, outerD, outerR, innerW, innerD, innerR, depth, bevelSize, bevelThick) {
    const outerPath = _createRoundedRectPath(THREE, outerW, outerD, outerR, 0, 0, false);
    const shape = new THREE.Shape(outerPath.getPoints(16));
    const innerHole = _createRoundedRectPath(THREE, innerW, innerD, innerR, 0, 0, true);
    shape.holes.push(innerHole);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: bevelSize > 0 && bevelThick > 0,
      bevelSize: bevelSize || 0,
      bevelThickness: bevelThick || 0,
      bevelSegments: bevelSize > 0 ? 2 : 1,
      curveSegments: 16
    });
    geo.rotateX(-Math.PI / 2);
    return geo;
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
  function _createSimWorld(diceIndices, initStates, isPourMode, initCupPose) {
    const cupInitX = (initCupPose && typeof initCupPose.x === 'number') ? initCupPose.x : CUP_IDLE_X;
    const cupInitY = (initCupPose && typeof initCupPose.y === 'number') ? initCupPose.y : CUP_SHAKE_Y;
    const cupInitZ = (initCupPose && typeof initCupPose.z === 'number') ? initCupPose.z : CUP_IDLE_Z;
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

        // 레드 천 플레이 영역 외곽 4벽 (상단 3D 플라스틱 보관함 영역과 완벽 분리)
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
        const cupState = { x: cupInitX, y: cupInitY, z: cupInitZ, vx: 0, vz: 0, ax: 0, az: 0 };
        const cupBody = world.createRigidBody(
          R.RigidBodyDesc.kinematicPositionBased().setTranslation(cupState.x, cupState.y, cupState.z)
        );
        const cupColliders = [];
        const addCupCol = (desc) => {
          const col = world.createCollider(desc, cupBody);
          cupColliders.push(col);
          return col;
        };
        addCupCol(R.ColliderDesc.cuboid(1.58, 0.24, 1.58).setTranslation(0, CUP_FLOOR_OFFSET - 0.24, 0).setRestitution(0.54).setFriction(0.22));
        const ceilCol = addCupCol(R.ColliderDesc.cuboid(1.62, 0.26, 1.62).setTranslation(0, CUP_CEIL_OFFSET + 0.26, 0).setRestitution(0.42).setFriction(0.15));
        const segs = 12;
        const wallThickHalf = 0.30;
        const ringR = CUP_INNER_R + wallThickHalf;
        for (let s = 0; s < segs; s++) {
          const ang = (s / segs) * Math.PI * 2;
          const wx = Math.cos(ang) * ringR;
          const wz = Math.sin(ang) * ringR;
          const q = _quatFromEulerXYZ(0, -ang, 0);
          addCupCol(
            R.ColliderDesc.cuboid(wallThickHalf, 1.25, 0.60)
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
          const rad = diceIndices.length > 1 ? 0.58 : 0;
          const baseQ = getRestQuatForFace((idx % 6) + 1, (rank - 2) * 0.36);
          const bd = R.RigidBodyDesc.dynamic()
            .setTranslation(
              st ? st.x : cupInitX + Math.cos(ang) * rad,
              st ? st.y : cupInitY + CUP_FLOOR_OFFSET + DIE_HALF + 0.01,
              st ? st.z : cupInitZ + Math.sin(ang) * rad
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
            const pdx = (pourDir && typeof pourDir.x === 'number') ? pourDir.x : -0.76;
            const pdz = (pourDir && typeof pourDir.z === 'number') ? pourDir.z : 0.65;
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

    const fb = new _FallbackPhysicsWorld(diceIndices, initStates, initCupPose);
    if (isPourMode) fb.setCup(0, 6, FELT_CENTER_Z, 0, 0, false);
    return {
      isRapier: false,
      setCup(x, y, z, vx, vz, active) { fb.setCup(x, y, z, vx, vz, active); },
      applyPourImpulse(throwVx, throwVz, pourDir) {
        const keys = Object.keys(fb.bodies);
        const pdx = (pourDir && typeof pourDir.x === 'number') ? pourDir.x : -0.76;
        const pdz = (pourDir && typeof pourDir.z === 'number') ? pourDir.z : 0.65;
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
    if (THREE.ACESFilmicToneMapping) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.94;
    }

    // ── Pass 1: 원근감 3D 테이블·바구니·물리 굴림 씬 ──
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#181a1f').convertSRGBToLinear();

    const perspCam = new THREE.PerspectiveCamera(36.5, STAGE_ASPECT, 0.1, 60);
    perspCam.up.set(0, 0, -1);
    perspCam.position.set(CAM_POS.x, CAM_POS.y, CAM_POS.z);
    perspCam.lookAt(CAM_TARGET.x, CAM_TARGET.y, CAM_TARGET.z);

    // ── Pass 2: 직교 투영(Orthographic) 윗면 전용 쇼케이스 & 3D 상단 플라스틱 보관함 씬 ──
    const overlayScene = new THREE.Scene();
    const orthoCam = new THREE.OrthographicCamera(
      -VIEW_HALF_W, VIEW_HALF_W,
      VIEW_HALF_H, -VIEW_HALF_H,
      0.1, 40
    );
    orthoCam.up.set(0, 0, -1);
    orthoCam.position.set(0, 12.8, 0);
    orthoCam.lookAt(0, 0, 0);

    // Pass 1 조명 (자연스러운 실내 확산광 + 사선 키 라이트로 과도한 빛 비춤 및 플라스틱 번들거림 완화)
    scene.add(new THREE.AmbientLight('#f4f5f7', 0.34));
    scene.add(new THREE.HemisphereLight('#f6efe6', '#281816', 0.26));

    const dirLight = new THREE.DirectionalLight('#fff5e6', 0.64);
    dirLight.position.set(6.2, 11.4, -3.6);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 28;
    dirLight.shadow.camera.left = -5.5;
    dirLight.shadow.camera.right = 5.5;
    dirLight.shadow.camera.top = 5.5;
    dirLight.shadow.camera.bottom = -5.5;
    dirLight.shadow.bias = -0.0005;
    dirLight.shadow.normalBias = 0.02;
    dirLight.shadow.radius = 2.6;
    scene.add(dirLight);

    const fillLight = new THREE.DirectionalLight('#dce4f2', 0.18);
    fillLight.position.set(-5.8, 7.6, 4.2);
    scene.add(fillLight);

    // Pass 3: 바구니가 상단 보관함 위를 지나갈 때 항상 보관 주사위·칸막이보다 위에 그려지도록 하는 전용 씬
    const cupTopScene = new THREE.Scene();
    cupTopScene.add(new THREE.AmbientLight('#f4f5f7', 0.34));
    cupTopScene.add(new THREE.HemisphereLight('#f6efe6', '#281816', 0.26));
    const topDirLight = new THREE.DirectionalLight('#fff5e6', 0.64);
    topDirLight.position.set(6.2, 11.4, -3.6);
    cupTopScene.add(topDirLight);
    const topFillLight = new THREE.DirectionalLight('#dce4f2', 0.18);
    topFillLight.position.set(-5.8, 7.6, 4.2);
    cupTopScene.add(topFillLight);

    // Pass 2 (직교 쇼케이스/보관함) 조명 (눈부신 백화 없이 자연스러운 상아색 레진 톤 유지)
    overlayScene.add(new THREE.AmbientLight('#f7f6f2', 0.58));
    const ovLight = new THREE.DirectionalLight('#fff7eb', 0.24);
    ovLight.position.set(4.2, 11.5, -2.6);
    overlayScene.add(ovLight);

    const disposables = [];

    // 1. 트레이 바닥 레드 우븐 천 플레이 영역 (금색 테두리 라인 없음)
    const { mapTex: feltTex, bumpTex: feltBump } = _createRedClothTextures(THREE);
    disposables.push(feltTex, feltBump);
    const feltGeo = new THREE.PlaneGeometry(FELT_W + 0.14, FELT_D + 0.14);
    const feltMat = new THREE.MeshStandardMaterial({
      map: feltTex,
      bumpMap: feltBump,
      bumpScale: 0.036,
      roughness: 0.96,
      metalness: 0.0
    });
    const feltMesh = new THREE.Mesh(feltGeo, feltMat);
    feltMesh.rotation.x = -Math.PI / 2;
    feltMesh.position.set(0, 0.002, FELT_CENTER_Z);
    feltMesh.receiveShadow = true;
    scene.add(feltMesh);
    disposables.push(feltGeo, feltMat);

    // 2. 둥근 몰딩 검정 플라스틱 트레이 (차분한 무광/새틴 플라스틱 & 브러시드 실버 림)
    const plasticBump = _createBlackPlasticBumpTexture(THREE);
    const blackPlasticMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#262a31').convertSRGBToLinear(),
      bumpMap: plasticBump,
      bumpScale: 0.009,
      roughness: 0.58,
      metalness: 0.04
    });
    const grooveDarkPlasticMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#15171c').convertSRGBToLinear(),
      bumpMap: plasticBump,
      bumpScale: 0.009,
      roughness: 0.66,
      metalness: 0.03
    });
    const rackPlasticMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#2c3038').convertSRGBToLinear(),
      bumpMap: plasticBump,
      bumpScale: 0.009,
      roughness: 0.56,
      metalness: 0.04
    });
    const innerSlopeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#2e2225').convertSRGBToLinear(),
      roughness: 0.74,
      metalness: 0.02
    });
    const silverTrimMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#b2b8c2').convertSRGBToLinear(),
      roughness: 0.50,
      metalness: 0.26
    });
    disposables.push(plasticBump, blackPlasticMat, grooveDarkPlasticMat, rackPlasticMat, innerSlopeMat, silverTrimMat);

    // 2-a. 외곽 새틴 실버 트림 쉘 (1.04 : 1 화면 가득 차는 비율)
    const silverShellGeo = _createRoundedRingGeo(THREE, 8.44, 8.16, 0.90, 8.24, 7.96, 0.80, 0.74, 0.025, 0.025);
    const silverShellMesh = new THREE.Mesh(silverShellGeo, silverTrimMat);
    silverShellMesh.position.set(0, 0.01, 0);
    silverShellMesh.castShadow = true;
    silverShellMesh.receiveShadow = true;
    scene.add(silverShellMesh);
    disposables.push(silverShellGeo);

    // 2-b. 트레이 검정 플라스틱 메인 프레임 베이스
    const frameBaseGeo = _createRoundedRingGeo(THREE, 8.28, 8.00, 0.82, 7.04, 6.84, 0.30, 0.70, 0, 0);
    const frameBaseMesh = new THREE.Mesh(frameBaseGeo, grooveDarkPlasticMat);
    frameBaseMesh.position.set(0, 0, 0);
    frameBaseMesh.castShadow = true;
    frameBaseMesh.receiveShadow = true;
    scene.add(frameBaseMesh);
    disposables.push(frameBaseGeo);

    // 2-c. 사진과 동일한 4겹 동심원 계단식 양각 립
    const ribRings = [
      [8.22, 7.94, 0.80, 8.00, 7.72, 0.70],
      [7.90, 7.62, 0.66, 7.68, 7.42, 0.56],
      [7.58, 7.32, 0.52, 7.38, 7.12, 0.42],
      [7.28, 7.04, 0.39, 7.04, 6.84, 0.30]
    ];
    ribRings.forEach((r) => {
      const rg = _createRoundedRingGeo(THREE, r[0], r[1], r[2], r[3], r[4], r[5], 0.075, 0.014, 0.014);
      const rm = new THREE.Mesh(rg, blackPlasticMat);
      rm.position.set(0, 0.695, 0);
      rm.castShadow = true;
      rm.receiveShadow = true;
      scene.add(rm);
      disposables.push(rg);
    });

    // 2-d. 레드 천 영역을 감싸는 좌·우·하단 경사 내벽 (부드러운 마이터 사다리꼴 면)
    const addBevelWall = (p0, p1, p2, p3, mat) => {
      const geo = new THREE.BufferGeometry();
      const verts = new Float32Array([
        p0[0], p0[1], p0[2],
        p1[0], p1[1], p1[2],
        p2[0], p2[1], p2[2],
        p0[0], p0[1], p0[2],
        p2[0], p2[1], p2[2],
        p3[0], p3[1], p3[2]
      ]);
      geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      scene.add(mesh);
      disposables.push(geo);
      return mesh;
    };
    addBevelWall([-3.52, 0.71, -1.94], [-3.52, 0.71, 3.42], [-3.24, 0.0, 3.16], [-3.24, 0.0, -1.92], innerSlopeMat);
    addBevelWall([3.52, 0.71, 3.42], [3.52, 0.71, -1.94], [3.24, 0.0, -1.92], [3.24, 0.0, 3.16], innerSlopeMat);
    addBevelWall([-3.52, 0.71, 3.42], [3.52, 0.71, 3.42], [3.24, 0.0, 3.16], [-3.24, 0.0, 3.16], innerSlopeMat);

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

    // 3. 상단 일체형 3D 5칸 블랙 플라스틱 주사위 보관함 도크 (TOP = -Z · 원근 역보정으로 직교 주사위와 0.000px 일치)
    const slotFloorY = 0.44;
    const kPerspAtY = (yPos) => (CAM_POS.y - yPos) / CAM_POS.y;
    const kFloor = kPerspAtY(slotFloorY);
    const kMid = kPerspAtY(0.62);

    // 3-a. 보관함 본체 베이스 (상단 레드 천 위로 0.44 높이로 솟아 그림자 드리움)
    addBox(7.08, slotFloorY, 1.50, 0, slotFloorY * 0.5, -2.71, grooveDarkPlasticMat, true);
    // 3-b. 보관함 뒷벽 & 앞 턱 고정 바
    addBox(7.08, 0.37, 0.18, 0, 0.625, -3.37, rackPlasticMat, true);
    addBox(7.08, 0.14, 0.18, 0, slotFloorY + 0.07, -2.06, rackPlasticMat, true);
    // 보관함 앞면 경사 페이스 (+Y, +Z 방향 법선)
    addBevelWall([-3.24, 0.0, -1.91], [3.24, 0.0, -1.91], [3.52, 0.58, -1.97], [-3.52, 0.58, -1.97], grooveDarkPlasticMat);
    // 좌·우 외곽 숄더 블록 (최외곽 칸과 프레임 내벽 이음새 마감)
    addBox(0.38, 0.36, 1.40, -3.36, 0.61, -2.71, rackPlasticMat, true);
    addBox(0.38, 0.36, 1.40, 3.36, 0.61, -2.71, rackPlasticMat, true);

    const slotFloorTex = _createPlasticSlotFloorTexture(THREE);
    const slotFloorMat = new THREE.MeshStandardMaterial({
      map: slotFloorTex,
      bumpMap: plasticBump,
      bumpScale: 0.008,
      roughness: 0.64,
      metalness: 0.03
    });
    const dockFloorGeo = new THREE.PlaneGeometry(DOCK_SLOT_SIZE * kFloor, DOCK_SLOT_SIZE * kFloor);
    disposables.push(slotFloorTex, slotFloorMat, dockFloorGeo);

    for (let s = 0; s < 5; s++) {
      const sx = (s - 2) * DOCK_SLOT_STEP;
      const padMesh = new THREE.Mesh(dockFloorGeo, slotFloorMat);
      padMesh.rotation.x = -Math.PI / 2;
      padMesh.position.set(sx * kFloor, slotFloorY + 0.006, DOCK_Z * kFloor);
      padMesh.receiveShadow = true;
      scene.add(padMesh);
    }

    // 3-c. 6개 사다리꼴 경사 베벨 수직 칸막이 (우측 상단 조명을 받아 선명한 엣지 하이라이트 형성)
    const divProfile = new THREE.Shape();
    divProfile.moveTo(-0.074, 0);
    divProfile.lineTo(0.074, 0);
    divProfile.lineTo(0.042, 0.34);
    divProfile.lineTo(-0.042, 0.34);
    divProfile.closePath();
    const divWallGeo = new THREE.ExtrudeGeometry(divProfile, {
      depth: 1.36,
      bevelEnabled: true,
      bevelSize: 0.015,
      bevelThickness: 0.015,
      bevelSegments: 2
    });
    disposables.push(divWallGeo);

    for (let d = 0; d < 6; d++) {
      const wallX = (d - 2.5) * DOCK_SLOT_STEP * kMid;
      const wallMesh = new THREE.Mesh(divWallGeo, rackPlasticMat);
      wallMesh.position.set(wallX, slotFloorY + 0.01, -3.38);
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      scene.add(wallMesh);
    }

    // 4. 라운드 주사위 공유 지오메트리 & 6면 머티리얼 (물리 씬 + 직교 오버레이 씬 공용)
    const dieGeo = _createRoundedDiceGeometry(THREE);
    disposables.push(dieGeo);
    const faceOrderForMaterials = [3, 4, 1, 6, 2, 5]; // +X,-X,+Y,-Y,+Z,-Z
    const diceMats = faceOrderForMaterials.map(v => {
      const tex = _createFaceTexture(THREE, v);
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.58, metalness: 0.01 });
      disposables.push(tex, mat);
      return mat;
    });

    const diceMeshes = [];
    const overlayDiceMeshes = [];
    const overlayShadows = [];
    const softShadowTex = _createSoftShadowTexture(THREE);
    const softShadowGeo = new THREE.PlaneGeometry(1.04, 1.04);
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

    // 5. 검정 천 겉면 & 두툼한 검정 천 상단 림 + 빨강 천 내부 3D 다이스 바구니
    const cupGroup = new THREE.Group();
    const { mapTex: blackClothTex, bumpTex: blackClothBump } = _createBlackClothTextures(THREE);
    const { floorTex: cupFloorTex, wallTex: cupWallTex, bumpTex: cupInteriorBump } = _createRedClothInteriorTextures(THREE);
    disposables.push(blackClothTex, blackClothBump, cupFloorTex, cupWallTex, cupInteriorBump);

    const blackClothMat = new THREE.MeshStandardMaterial({
      map: blackClothTex,
      bumpMap: blackClothBump,
      bumpScale: 0.058,
      roughness: 0.94,
      metalness: 0.0
    });

    const outerCupGeo = new THREE.CylinderGeometry(CUP_TOP_R, CUP_BOT_R, CUP_H, 48, 1, true);
    const outerCupMesh = new THREE.Mesh(outerCupGeo, blackClothMat);
    outerCupMesh.castShadow = false;
    outerCupMesh.receiveShadow = true;
    cupGroup.add(outerCupMesh);

    const innerCupGeo = new THREE.CylinderGeometry(CUP_TOP_R - 0.13, CUP_BOT_R - 0.10, CUP_H - 0.04, 48, 1, true);
    const innerCupMat = new THREE.MeshStandardMaterial({
      map: cupWallTex,
      bumpMap: cupInteriorBump,
      bumpScale: 0.045,
      roughness: 0.95,
      metalness: 0.0,
      side: THREE.BackSide
    });
    const innerCupMesh = new THREE.Mesh(innerCupGeo, innerCupMat);
    cupGroup.add(innerCupMesh);

    const botInnerGeo = new THREE.CircleGeometry(CUP_BOT_R - 0.09, 40);
    const botInnerMat = new THREE.MeshStandardMaterial({
      map: cupFloorTex,
      bumpMap: cupInteriorBump,
      bumpScale: 0.045,
      roughness: 0.95,
      metalness: 0.0
    });
    const botInnerMesh = new THREE.Mesh(botInnerGeo, botInnerMat);
    botInnerMesh.rotation.x = -Math.PI / 2;
    botInnerMesh.position.y = CUP_FLOOR_OFFSET;
    botInnerMesh.receiveShadow = true;
    cupGroup.add(botInnerMesh);

    const botOuterGeo = new THREE.CircleGeometry(CUP_BOT_R, 40);
    const botOuterMesh = new THREE.Mesh(botOuterGeo, blackClothMat);
    botOuterMesh.rotation.x = Math.PI / 2;
    botOuterMesh.position.y = -CUP_H * 0.5;
    cupGroup.add(botOuterMesh);

    // 두툼한 검정 천 말아올림 상단 림
    const rimTorusGeo = new THREE.TorusGeometry(CUP_TOP_R - 0.06, CUP_RIM_TUBE_R, 18, 48);
    const rimTorus = new THREE.Mesh(rimTorusGeo, blackClothMat);
    rimTorus.rotation.x = Math.PI / 2;
    rimTorus.position.y = CUP_H * 0.5;
    rimTorus.castShadow = false;
    rimTorus.receiveShadow = true;
    cupGroup.add(rimTorus);

    // 바구니 전용 일관된 소프트 바닥 그림자 (패스 전환 시 깜빡임/사라짐 완전 차단)
    const cupShadowGeo = new THREE.PlaneGeometry(CUP_TOP_R * 2.55, CUP_TOP_R * 2.55);
    const cupShadowMat = new THREE.MeshBasicMaterial({
      map: softShadowTex,
      transparent: true,
      opacity: 0.38,
      depthWrite: false
    });
    const cupShadowMesh = new THREE.Mesh(cupShadowGeo, cupShadowMat);
    cupShadowMesh.rotation.x = -Math.PI / 2;
    cupShadowMesh.position.set(CUP_IDLE_X - 0.22, 0.012, CUP_IDLE_Z + 0.14);
    cupShadowMesh.visible = true;
    scene.add(cupShadowMesh);

    disposables.push(
      outerCupGeo, blackClothMat, innerCupGeo, innerCupMat,
      botInnerGeo, botInnerMat, botOuterGeo, rimTorusGeo,
      cupShadowGeo, cupShadowMat
    );
    scene.add(cupGroup);

    // ── 상태 변수 ──
    let phase = 'IDLE_IN_CUP'; // IDLE_IN_CUP | SHAKING | POURING | SHOWCASE
    let keptMask = [false, false, false, false, false];
    let keeperSlots = [null, null, null, null, null];
    let currentValues = [1, 2, 3, 4, 5];
    let hasInitializedOnce = false;

    let shakeSim = null;
    let cupTarget = { x: CUP_IDLE_X, z: CUP_IDLE_Z, vx: 0, vz: 0 };
    let cupCurrent = { x: CUP_IDLE_X, y: CUP_SHAKE_Y, z: CUP_IDLE_Z, rotX: 0, rotZ: 0 };

    let cupEnterAnim = null;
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
      // 바구니 소프트 그림자를 바구니 위치·높이와 항상 일관되게 동기화 (조건부 사라짐 방지)
      if (cupGroup.visible) {
        const hLift = Math.max(0, cupGroup.position.y - CUP_SHAKE_Y);
        const insideTrayFactor = Math.max(
          0,
          1 - Math.max(0, Math.abs(cupGroup.position.x) - FELT_HALF_W) * 0.7 - Math.max(0, cupGroup.position.z - FELT_MAX_Z) * 0.7
        );
        const fade = Math.max(0, 1 - hLift / 3.2) * insideTrayFactor;
        cupShadowMesh.visible = fade > 0.02;
        if (cupShadowMesh.visible) {
          cupShadowMesh.position.set(cupGroup.position.x - 0.22, 0.012, cupGroup.position.z + 0.14);
          const s = (1 + hLift * 0.08) * Math.max(0.75, cupGroup.scale.x || 1);
          cupShadowMesh.scale.set(s, s, 1);
          cupShadowMat.opacity = 0.38 * fade;
        }
      } else {
        cupShadowMesh.visible = false;
      }

      // 바구니가 상단 보관함(-Z) 경계/위쪽으로 지나갈 때는 보관된 주사위·플라스틱 칸막이보다도 항상 위에 그려지도록 최상단 패스(Pass 3)로 이동
      const promoteCupOverDock = cupGroup.visible && (cupGroup.position.z - (CUP_TOP_R + 0.55) < DOCK_DIVIDER_Z);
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
        scale: 1.32
      };
    }

    function _computeShowcaseTargets(kept, values) {
      const active = [];
      for (let i = 0; i < 5; i++) {
        if (!kept[i]) active.push(i);
      }
      active.sort((a, b) => (values[a] - values[b]) || (a - b));

      const count = active.length;
      // 레드 천 중앙 가로가 좌우 꽉 차도록 큼직하게 일직선 정렬
      const scale = 1.68;
      const spreadX = count >= 5 ? 1.28 : (count === 4 ? 1.50 : 1.66);
      const targets = {};

      active.forEach((dieIdx, rank) => {
        const pos = {
          x: (rank - (count - 1) / 2) * spreadX,
          y: 3.2,
          z: FELT_CENTER_Z
        };
        const q = getShowcaseQuatForFace(values[dieIdx] || 1, CAM_POS, CAM_TARGET);
        targets[dieIdx] = { pos, q, scale, rank };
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
        // 상단 플라스틱 보관함(pos.z <= DOCK_DIVIDER_Z) 안으로 올라갈수록 그림자가 정중앙 포켓 안쪽으로 수렴
        const dockStartZ = DOCK_DIVIDER_Z + 0.85;
        const dockBlend = Math.max(0, Math.min(1, (dockStartZ - pos.z) / (dockStartZ - DOCK_Z)));
        const elev = Math.max(0, pos.y - 1.45);
        const offX = (1 - dockBlend) * (0.08 + elev * 0.03) + dockBlend * -0.025;
        const offZ = (1 - dockBlend) * (0.10 + elev * 0.04) + dockBlend * 0.025;
        sh.position.set(pos.x + offX, 0.42, pos.z + offZ);
        sh.scale.setScalar(scale * ((1 - dockBlend) * (0.95 + elev * 0.04) + dockBlend * 0.88));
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

    const CUP_DIE_OFFSETS = [
      [-0.56, -0.40],
      [0.54, -0.42],
      [0.0, 0.04],
      [-0.52, 0.46],
      [0.56, 0.44]
    ];

    function _layoutIdleCup(kept, values, providedSlots) {
      cupEnterAnim = null;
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
      cupCurrent = { x: CUP_IDLE_X, y: CUP_SHAKE_Y, z: CUP_IDLE_Z, rotX: 0, rotZ: 0 };
      cupGroup.position.set(cupCurrent.x, cupCurrent.y, cupCurrent.z);
      cupGroup.rotation.set(0, 0, 0);
      cupGroup.scale.set(1, 1, 1);

      const floorY = cupCurrent.y + CUP_FLOOR_OFFSET + DIE_HALF + 0.01;
      active.forEach((idx, rank) => {
        const off = CUP_DIE_OFFSETS[rank % CUP_DIE_OFFSETS.length];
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

    function _spawnShakeSimFromCurrentDice(activeIndices) {
      if (shakeSim) { shakeSim.free(); shakeSim = null; }
      const initStates = {};
      const floorY = cupCurrent.y + CUP_FLOOR_OFFSET + DIE_HALF + 0.008;
      activeIndices.forEach((idx, rank) => {
        const off = CUP_DIE_OFFSETS[rank % CUP_DIE_OFFSETS.length];
        const m = diceMeshes[idx];
        const restQ = getRestQuatForFace(currentValues[idx] || (idx + 1), (rank - 2) * 0.36);
        initStates[idx] = {
          x: m ? m.position.x : (cupCurrent.x + off[0]),
          y: floorY,
          z: m ? m.position.z : (cupCurrent.z + off[1]),
          qx: m ? m.quaternion.x : restQ.x,
          qy: m ? m.quaternion.y : restQ.y,
          qz: m ? m.quaternion.z : restQ.z,
          qw: m ? m.quaternion.w : restQ.w,
          vx: 0, vy: 0, vz: 0,
          wx: 0, wy: 0, wz: 0
        };
      });
      shakeSim = _createSimWorld(activeIndices, initStates, false, cupCurrent);
    }

    function _startCupEnterAnim(mode, kept, values, providedSlots, captureFromOverlay) {
      if (shakeSim) { shakeSim.free(); shakeSim = null; }
      currentValues = [...(values || currentValues)];
      _syncKeeperSlotsArray(kept, providedSlots);

      const startCup = {
        x: 6.4,
        y: CUP_SHAKE_Y + 1.05,
        z: FELT_CENTER_Z - 1.15,
        rotX: 0.14,
        rotZ: -0.34
      };
      cupCurrent = { ...startCup };
      cupGroup.visible = true;
      cupGroup.position.set(cupCurrent.x, cupCurrent.y, cupCurrent.z);
      cupGroup.rotation.set(cupCurrent.rotX, 0, cupCurrent.rotZ);
      cupGroup.scale.set(1, 1, 1);

      const kGround = (CAM_POS.y - DIE_HALF) / CAM_POS.y;
      const activeIndices = [];
      const dieStarts = {};
      const floorYStart = cupCurrent.y + CUP_FLOOR_OFFSET + DIE_HALF + 0.01;

      for (let i = 0; i < 5; i++) {
        if (keptMask[i]) {
          diceMeshes[i].visible = false;
        } else {
          const rank = activeIndices.length;
          activeIndices.push(i);
          const off = CUP_DIE_OFFSETS[rank % CUP_DIE_OFFSETS.length];
          const targetQ = getRestQuatForFace(currentValues[i] || (i + 1), (rank - 2) * 0.36);

          const ovM = overlayDiceMeshes[i];
          const useOverlay = captureFromOverlay && ovM && ovM.visible;
          const startPos = useOverlay
            ? { x: ovM.position.x * kGround, y: DIE_HALF, z: ovM.position.z * kGround }
            : { x: cupCurrent.x + off[0], y: floorYStart, z: cupCurrent.z + off[1] };
          const startQ = useOverlay
            ? { x: ovM.quaternion.x, y: ovM.quaternion.y, z: ovM.quaternion.z, w: ovM.quaternion.w }
            : { ...targetQ };

          overlayDiceMeshes[i].visible = false;
          if (overlayShadows[i]) overlayShadows[i].visible = false;
          dieTweens[i] = null;

          diceMeshes[i].visible = true;
          diceMeshes[i].scale.set(1, 1, 1);
          diceMeshes[i].position.set(startPos.x, startPos.y, startPos.z);
          diceMeshes[i].quaternion.set(startQ.x, startQ.y, startQ.z, startQ.w);

          dieStarts[i] = {
            pos: startPos,
            q: startQ,
            targetQ,
            off,
            inCupRide: !useOverlay
          };
        }
      }
      _syncKeptDiceOnDock(false);

      cupEnterAnim = {
        mode,
        startTime: performance.now(),
        durationMs: CUP_ENTER_DURATION_MS,
        startCup,
        activeIndices,
        dieStarts
      };
    }

    const _projV = new THREE.Vector3();
    function _beginShowcase(kept, values, onShowcaseReady, fromPour, providedSlots) {
      cupEnterAnim = null;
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
      cupEnterAnim = null;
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
      const pdx = pourDir && typeof pourDir.x === 'number' ? pourDir.x : -0.76;
      const pdz = pourDir && typeof pourDir.z === 'number' ? pourDir.z : 0.65;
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

      if (cupEnterAnim) {
        const elapsed = Math.max(0, now - cupEnterAnim.startTime);
        const t = Math.min(1, elapsed / cupEnterAnim.durationMs);
        const ease = 1 - Math.pow(1 - t, 3);
        const destX = cupEnterAnim.mode === 'SHAKE' ? cupTarget.x : CUP_IDLE_X;
        const destZ = cupEnterAnim.mode === 'SHAKE' ? cupTarget.z : CUP_IDLE_Z;
        const sc = cupEnterAnim.startCup;

        cupCurrent.x = sc.x + (destX - sc.x) * ease;
        cupCurrent.y = sc.y + (CUP_SHAKE_Y - sc.y) * ease;
        cupCurrent.z = sc.z + (destZ - sc.z) * ease;
        cupCurrent.rotX = sc.rotX * (1 - ease);
        cupCurrent.rotZ = sc.rotZ * (1 - ease);

        cupGroup.visible = true;
        cupGroup.position.set(cupCurrent.x, cupCurrent.y, cupCurrent.z);
        cupGroup.rotation.set(cupCurrent.rotX, 0, cupCurrent.rotZ);
        cupGroup.scale.set(1, 1, 1);

        const floorY = cupCurrent.y + CUP_FLOOR_OFFSET + DIE_HALF + 0.01;
        cupEnterAnim.activeIndices.forEach((idx) => {
          const ds = cupEnterAnim.dieStarts[idx];
          if (!ds || keptMask[idx]) return;
          const tx = cupCurrent.x + ds.off[0];
          const ty = floorY;
          const tz = cupCurrent.z + ds.off[1];
          if (ds.inCupRide) {
            diceMeshes[idx].position.set(tx, ty, tz);
            diceMeshes[idx].quaternion.set(ds.targetQ.x, ds.targetQ.y, ds.targetQ.z, ds.targetQ.w);
          } else {
            const hop = Math.sin(t * Math.PI) * 1.05;
            diceMeshes[idx].position.set(
              ds.pos.x + (tx - ds.pos.x) * ease,
              ds.pos.y + (ty - ds.pos.y) * ease + hop,
              ds.pos.z + (tz - ds.pos.z) * ease
            );
            qA.set(ds.q.x, ds.q.y, ds.q.z, ds.q.w);
            qB.set(ds.targetQ.x, ds.targetQ.y, ds.targetQ.z, ds.targetQ.w);
            qA.slerp(qB, ease);
            diceMeshes[idx].quaternion.copy(qA);
          }
        });

        if (t >= 1) {
          const finishedMode = cupEnterAnim.mode;
          const activeIndices = cupEnterAnim.activeIndices;
          const starts = cupEnterAnim.dieStarts;
          cupEnterAnim = null;
          cupCurrent = { x: destX, y: CUP_SHAKE_Y, z: destZ, rotX: 0, rotZ: 0 };
          cupGroup.position.set(destX, CUP_SHAKE_Y, destZ);
          cupGroup.rotation.set(0, 0, 0);
          const snapFloorY = CUP_SHAKE_Y + CUP_FLOOR_OFFSET + DIE_HALF + 0.01;
          activeIndices.forEach((idx) => {
            const ds = starts[idx];
            if (!ds || keptMask[idx]) return;
            diceMeshes[idx].position.set(destX + ds.off[0], snapFloorY, destZ + ds.off[1]);
            diceMeshes[idx].quaternion.set(ds.targetQ.x, ds.targetQ.y, ds.targetQ.z, ds.targetQ.w);
          });
          if (finishedMode === 'SHAKE' && phase === 'SHAKING') {
            _spawnShakeSimFromCurrentDice(activeIndices);
          }
        }
      } else if (phase === 'SHAKING' && shakeSim) {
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
          cupCurrent.x = Math.max(-CUP_DRAG_MAX_X, Math.min(CUP_DRAG_MAX_X, cupCurrent.x + rawDx * stepScale));
          cupCurrent.z = Math.max(CUP_DRAG_MIN_Z, Math.min(CUP_DRAG_MAX_Z, cupCurrent.z + rawDz * stepScale));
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
        const shouldAnimateIn = hasInitializedOnce && !cupGroup.visible;
        hasInitializedOnce = true;
        if (shakeSim) { shakeSim.free(); shakeSim = null; }
        pourAnim = null;
        showcaseReadyCb = null;
        dieTweens = [null, null, null, null, null];
        phase = 'IDLE_IN_CUP';
        if (shouldAnimateIn) {
          cupTarget = { x: CUP_IDLE_X, z: CUP_IDLE_Z, vx: 0, vz: 0 };
          _startCupEnterAnim('IDLE', kept, values, providedSlots, false);
        } else {
          _layoutIdleCup(kept, values, providedSlots);
        }
      },

      startShake(kept, values, providedSlots) {
        const wasOverlay = (phase === 'SHOWCASE');
        const wasCupHidden = !cupGroup.visible || phase === 'SHOWCASE' || phase === 'POURING';
        if (shakeSim) { shakeSim.free(); shakeSim = null; }
        pourAnim = null;
        showcaseReadyCb = null;
        phase = 'SHAKING';
        currentValues = [...(values || currentValues)];
        _syncKeeperSlotsArray(kept, providedSlots);

        if (cupEnterAnim) {
          cupEnterAnim.mode = 'SHAKE';
          return;
        }

        if (wasCupHidden) {
          cupTarget = { x: CUP_IDLE_X, z: CUP_IDLE_Z, vx: 0, vz: 0 };
          _startCupEnterAnim('SHAKE', kept, currentValues, keeperSlots, wasOverlay);
          return;
        }

        cupCurrent = { x: cupCurrent.x, y: CUP_SHAKE_Y, z: cupCurrent.z, rotX: 0, rotZ: 0 };
        cupTarget = { x: cupCurrent.x, z: cupCurrent.z, vx: 0, vz: 0 };

        const activeIndices = [];
        const initStates = {};
        const floorY = cupCurrent.y + CUP_FLOOR_OFFSET + DIE_HALF + 0.008;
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
            const off = CUP_DIE_OFFSETS[rank % CUP_DIE_OFFSETS.length];
            const restQ = getRestQuatForFace(currentValues[i] || (i + 1), (rank - 2) * 0.36);
            // 사용자가 움직이기 전까지는 제자리 정지 상태로 대기 (누르고만 있어도 흔들리지 않음)
            initStates[i] = {
              x: cupCurrent.x + off[0],
              y: floorY,
              z: cupCurrent.z + off[1],
              qx: restQ.x, qy: restQ.y, qz: restQ.z, qw: restQ.w,
              vx: 0, vy: 0, vz: 0,
              wx: 0, wy: 0, wz: 0
            };
            _applyDiePose(i, initStates[i]);
          }
        }
        _syncKeptDiceOnDock(false);
        shakeSim = _createSimWorld(activeIndices, initStates, false, cupCurrent);
      },

      setCupDragTarget(nx, nz, vx, vz) {
        // nx, nz ∈ [-1, 1] -> 레드 천 영역 내 넓은 반경으로 경쾌하게 흔들기
        cupTarget.x = Math.max(-CUP_DRAG_MAX_X, Math.min(CUP_DRAG_MAX_X, (nx || 0) * CUP_DRAG_MAX_X));
        cupTarget.z = Math.max(CUP_DRAG_MIN_Z, Math.min(CUP_DRAG_MAX_Z, FELT_CENTER_Z + (nz || 0) * 0.90));
        cupTarget.vx = Math.max(-22, Math.min(22, vx || 0));
        cupTarget.vz = Math.max(-22, Math.min(22, vz || 0));
      },

      releaseAndSimulatePour(kept, throwVx, throwVz, onComplete, providedSlots) {
        _syncKeeperSlotsArray(kept, providedSlots);
        if (cupEnterAnim) {
          const activeOnEnter = cupEnterAnim.activeIndices;
          const starts = cupEnterAnim.dieStarts;
          cupEnterAnim = null;
          cupCurrent = {
            x: Math.max(-CUP_DRAG_MAX_X, Math.min(CUP_DRAG_MAX_X, cupTarget.x)),
            y: CUP_SHAKE_Y,
            z: Math.max(CUP_DRAG_MIN_Z, Math.min(CUP_DRAG_MAX_Z, cupTarget.z)),
            rotX: 0,
            rotZ: 0
          };
          const floorY = cupCurrent.y + CUP_FLOOR_OFFSET + DIE_HALF + 0.01;
          activeOnEnter.forEach((idx, rank) => {
            const ds = starts[idx];
            const off = (ds && ds.off) ? ds.off : CUP_DIE_OFFSETS[rank % CUP_DIE_OFFSETS.length];
            diceMeshes[idx].position.set(cupCurrent.x + off[0], floorY, cupCurrent.z + off[1]);
          });
        }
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
              const rank = activeIndices.length - 1;
              const off = CUP_DIE_OFFSETS[rank % CUP_DIE_OFFSETS.length];
              snapStates[i] = {
                x: Math.max(-FELT_HALF_W + DIE_HALF + 0.35, Math.min(FELT_HALF_W - DIE_HALF - 0.35, cupCurrent.x + off[0])),
                y: CUP_SHAKE_Y + CUP_FLOOR_OFFSET + DIE_HALF + 0.15,
                z: Math.min(FELT_MAX_Z - 0.85, Math.max(FELT_MIN_Z + 0.85, cupCurrent.z + off[1])),
                qx: rq.x, qy: rq.y, qz: rq.z, qw: rq.w,
                vx: _randRange(-1.5, 1.5), vy: 0, vz: _randRange(-1.5, 1.5),
                wx: _randRange(-14, 14), wy: _randRange(-12, 12), wz: _randRange(-14, 14)
              };
            }
          }
        }
        if (shakeSim) { shakeSim.free(); shakeSim = null; }

        const sim = _createSimWorld(activeIndices, snapStates, true, cupCurrent);
        const clampedVx = Math.max(-8, Math.min(8, throwVx || 0));
        const clampedVz = Math.max(-8, Math.min(8, throwVz || 0));
        const pSpeed = Math.hypot(clampedVx, clampedVz);
        let pdx = pSpeed > 1.0 ? clampedVx / pSpeed : -0.76;
        let pdz = pSpeed > 1.0 ? clampedVz / pSpeed : 0.65;
        // 벽 바로 앞에서 벽 쪽으로 쏟을 때 레드 천 중앙 쪽으로 자연스럽게 유도해 충분한 구름 공간 확보
        if (cupCurrent.x > FELT_HALF_W - 1.95 && pdx > 0.25) pdx = -Math.abs(pdx) * 0.5;
        if (cupCurrent.x < -FELT_HALF_W + 1.95 && pdx < -0.25) pdx = Math.abs(pdx) * 0.5;
        if (cupCurrent.z > FELT_MAX_Z - 1.65 && pdz > 0.25) pdz = -Math.abs(pdz) * 0.5;
        if (cupCurrent.z < FELT_MIN_Z + 1.65 && pdz < -0.25) pdz = Math.abs(pdz) * 0.5;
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
        cupEnterAnim = null;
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
        cupEnterAnim = null;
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
