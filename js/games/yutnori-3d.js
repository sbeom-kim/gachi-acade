/**
 * yutnori-3d.js - 전통 민속 윷놀이 리얼 3D 물리 윷 던지기 엔진 (v3.9.4)
 * - 암호학적 CSPRNG(crypto.getRandomValues + 기각 샘플링) 기반 난수 우선 결과 확정 후 3D 궤적 동기화
 * - Three.js r128 WebGL + 내장 3D 강체 물리(120Hz 순차 임펄스·마찰·반발·캡슐 충돌)
 * - 파워는 던지는 모션(높이·속도·회전)만 바꾸고, 결과는 난수 우선. 단 파워 80 초과 시 낙(판 밖 이탈) 확률 발생
 * - 반원통(D형) 참나무/자작나무 윷가락 4개 (0번 빽도 전용 × 각인) + 멍석 매트 무대
 * - 윷가락끼리 겹침 방지 & 30fps 보간(P2P 동일 궤적 재생 지원)
 */
const YutNori3D = (() => {
  'use strict';

  const STAGE_ASPECT = 1.48;
  const ARENA_HALF_W = 2.48;
  const ARENA_HALF_D = 1.56;

  // 윷가락 치수 (로컬 Z축: 길이, +Y: 둥근 등면(1), -Y: 평평한 배면(0)) - 캐주얼 아케이드 둥글한 나무 윷 비율
  const YUT_LEN = 1.92;
  const YUT_HALF_LEN = YUT_LEN * 0.5;
  const YUT_R = 0.215;
  const YUT_FLAT_OFFSET = -0.032;
  const YUT_CAP_HALF_SEG = YUT_HALF_LEN - YUT_R * 0.85;
  const PROB_FLAT = 0.40; // 기존 윷놀이 규칙 동일 (평면 배 40%, 둥근 등 60%)

  const CAM_POS = { x: 0, y: 6.25, z: 1.50 };
  const CAM_TARGET = { x: 0, y: 0.06, z: 0.0 };

  /* ═══════════════════════════════════════════════════════════════
     암호학적 난수 우선(Outcome-First) & 쿼터니언 수학 유틸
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

  // 모듈로 편향 0인 CSPRNG 기각 샘플링 기반 1/1000 정밀도 윷가락 앞/뒤 추첨
  function _rollFairStick(probFlat = PROB_FLAT) {
    const threshold = Math.max(1, Math.min(999, Math.round(probFlat * 1000)));
    if (_rngBuf && typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
      const limit = 4294967000; // Math.floor(2^32 / 1000) * 1000
      while (true) {
        globalThis.crypto.getRandomValues(_rngBuf);
        if (_rngBuf[0] < limit) {
          return ((_rngBuf[0] % 1000) < threshold) ? 0 : 1; // 0: 평면(배), 1: 둥근(등)
        }
      }
    }
    return (Math.random() < probFlat) ? 0 : 1;
  }

  function rollFairYutOutcome(probFlat = PROB_FLAT) {
    const sticks = [
      _rollFairStick(probFlat),
      _rollFairStick(probFlat),
      _rollFairStick(probFlat),
      _rollFairStick(probFlat)
    ];
    const count = (sticks[0] === 0 ? 1 : 0) + (sticks[1] === 0 ? 1 : 0) + (sticks[2] === 0 ? 1 : 0) + (sticks[3] === 0 ? 1 : 0);
    let key = 'do';
    if (count === 1) {
      key = (sticks[0] === 0) ? 'backdo' : 'do';
    } else if (count === 2) {
      key = 'gae';
    } else if (count === 3) {
      key = 'geol';
    } else if (count === 4) {
      key = 'yut';
    } else {
      key = 'mo';
    }
    return { sticks, key, flatCount: count };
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

  // +Y_local = 둥근 등면(× × × 각인, 결과 1 / 60%), -Y_local = 평평한 배면(민무늬·0번 빽도 정중앙 ×, 결과 0 / 40%)
  function readStickFaceFromQuat(qx, qy, qz, qw) {
    const worldUp = _rotateVecByQuat([0, 1, 0], qx, qy, qz, qw);
    return worldUp[1] >= 0 ? 1 : 0;
  }

  function getRestQuatForStick(val, yawRad = 0, rollSlight = 0) {
    const rollZ = (val === 0) ? (Math.PI + rollSlight) : rollSlight;
    const baseQ = _quatFromEulerXYZ(0, 0, rollZ);
    const yawQ = _quatFromEulerXYZ(0, yawRad, 0);
    return _normalizeQuat(_quatMultiply(yawQ, baseQ));
  }

  function _getStickRestY(val) {
    return val === 1 ? Math.abs(YUT_FLAT_OFFSET) + 0.004 : YUT_R + 0.004;
  }

  // 두 3D 선분(A: p1-q1, B: p2-q2) 간 최단 거리 및 최근접점 (2D XZ 겹침 검사 공용)
  function _closestPtsSegments3D(p1, q1, p2, q2) {
    const d1x = q1[0] - p1[0], d1y = q1[1] - p1[1], d1z = q1[2] - p1[2];
    const d2x = q2[0] - p2[0], d2y = q2[1] - p2[1], d2z = q2[2] - p2[2];
    const rx = p1[0] - p2[0], ry = p1[1] - p2[1], rz = p1[2] - p2[2];
    const a = d1x * d1x + d1y * d1y + d1z * d1z;
    const e = d2x * d2x + d2y * d2y + d2z * d2z;
    const f = d2x * rx + d2y * ry + d2z * rz;
    const EPS = 1e-8;
    let s = 0, t = 0;

    if (a <= EPS && e <= EPS) {
      s = 0; t = 0;
    } else if (a <= EPS) {
      s = 0; t = Math.max(0, Math.min(1, f / e));
    } else {
      const c = d1x * rx + d1y * ry + d1z * rz;
      if (e <= EPS) {
        t = 0; s = Math.max(0, Math.min(1, -c / a));
      } else {
        const b = d1x * d2x + d1y * d2y + d1z * d2z;
        const denom = a * e - b * b;
        s = denom !== 0 ? Math.max(0, Math.min(1, (b * f - c * e) / denom)) : 0;
        t = (b * s + f) / e;
        if (t < 0) {
          t = 0; s = Math.max(0, Math.min(1, -c / a));
        } else if (t > 1) {
          t = 1; s = Math.max(0, Math.min(1, (b - c) / a));
        }
      }
    }

    const c1 = [p1[0] + d1x * s, p1[1] + d1y * s, p1[2] + d1z * s];
    const c2 = [p2[0] + d2x * t, p2[1] + d2y * t, p2[2] + d2z * t];
    const dx = c2[0] - c1[0], dy = c2[1] - c1[1], dz = c2[2] - c1[2];
    return { c1, c2, dx, dy, dz, dist: Math.hypot(dx, dy, dz) };
  }

  // 착지 상태에서 4개 윷가락 캡슐(선분)이 서로 겹치거나 무대 밖을 벗어나지 않도록 XZ 평면 분리
  function _resolveStickCapsuleLayoutXZ(items) {
    const maxTipX = ARENA_HALF_W - YUT_R - 0.14;
    const maxTipZ = ARENA_HALF_D - YUT_R - 0.10;
    const minCapsuleDist = YUT_R * 2 + 0.10;
    const halfSeg = YUT_CAP_HALF_SEG;

    const clampItemEndpoints = (it) => {
      const ux = Math.sin(it.yaw) * halfSeg;
      const uz = Math.cos(it.yaw) * halfSeg;
      const spanX = Math.abs(ux);
      const spanZ = Math.abs(uz);
      const limX = Math.max(0.2, maxTipX - spanX);
      const limZ = Math.max(0.2, maxTipZ - spanZ);
      it.x = Math.max(-limX, Math.min(limX, it.x));
      it.z = Math.max(-limZ, Math.min(limZ, it.z));
    };

    for (let i = 0; i < items.length; i++) clampItemEndpoints(items[i]);

    for (let pass = 0; pass < 64; pass++) {
      let moved = false;
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const A = items[i];
          const B = items[j];
          const ax = Math.sin(A.yaw) * halfSeg, az = Math.cos(A.yaw) * halfSeg;
          const bx = Math.sin(B.yaw) * halfSeg, bz = Math.cos(B.yaw) * halfSeg;
          const res = _closestPtsSegments3D(
            [A.x - ax, 0, A.z - az], [A.x + ax, 0, A.z + az],
            [B.x - bx, 0, B.z - bz], [B.x + bx, 0, B.z + bz]
          );
          if (res.dist < minCapsuleDist) {
            moved = true;
            let nx = 0, nz = 0;
            if (res.dist > 1e-4) {
              nx = res.dx / res.dist;
              nz = res.dz / res.dist;
            } else {
              const cdx = B.x - A.x, cdz = B.z - A.z;
              const cd = Math.hypot(cdx, cdz);
              if (cd > 1e-4) {
                nx = cdx / cd; nz = cdz / cd;
              } else {
                nx = -az / Math.max(0.1, halfSeg);
                nz = ax / Math.max(0.1, halfSeg);
              }
            }
            const push = (minCapsuleDist - res.dist) * 0.56 + 0.02;
            A.x -= nx * push;
            A.z -= nz * push;
            B.x += nx * push;
            B.z += nz * push;
            if (pass > 10 && res.dist < minCapsuleDist) {
              A.yaw += 0.08;
              B.yaw -= 0.08;
            }
            clampItemEndpoints(A);
            clampItemEndpoints(B);
          }
        }
      }
      if (!moved) break;
    }

    // 최종 겹침 검증 후 잔여 겹침 시 여유 있는 교차 사선 슬롯으로 안전 재정렬
    let stillOverlaps = false;
    for (let i = 0; i < items.length && !stillOverlaps; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const A = items[i], B = items[j];
        const ax = Math.sin(A.yaw) * halfSeg, az = Math.cos(A.yaw) * halfSeg;
        const bx = Math.sin(B.yaw) * halfSeg, bz = Math.cos(B.yaw) * halfSeg;
        const res = _closestPtsSegments3D(
          [A.x - ax, 0, A.z - az], [A.x + ax, 0, A.z + az],
          [B.x - bx, 0, B.z - bz], [B.x + bx, 0, B.z + bz]
        );
        if (res.dist < YUT_R * 2 + 0.08) {
          stillOverlaps = true;
          break;
        }
      }
    }
    if (stillOverlaps) {
      const order = [0, 1, 2, 3];
      for (let k = order.length - 1; k > 0; k--) {
        const sw = Math.floor(_rand() * (k + 1));
        const t = order[k]; order[k] = order[sw]; order[sw] = t;
      }
      for (let k = 0; k < items.length; k++) {
        const slot = order[k];
        items[k].x = (slot - 1.5) * 0.96 + _randRange(-0.08, 0.08);
        items[k].z = _randRange(-0.34, 0.34);
        items[k].yaw = _randRange(-0.28, 0.28);
        clampItemEndpoints(items[k]);
      }
    }
  }

  // 물리 낙하 결과와 CSPRNG 확정 난수(targetSticks)를 일치시키기 위한 공중 보정 (착지 후 바닥 미끄러짐 제거)
  function _remapThrowFrames(frames, finalStates, targetSticks, startFrameIdx) {
    if (!Array.isArray(frames) || !frames.length) return;
    const identQ = { x: 0, y: 0, z: 0, w: 1 };
    const flipRollQ = { x: 0, y: 0, z: 1, w: 0 }; // 로컬 Z축 기준 180도 뒤집기
    const finalFrame = frames[frames.length - 1];

    const activeIndices = [];
    const activeItems = [];
    for (let i = 0; i < 4; i++) {
      const st = finalStates[i];
      if (!st) continue;
      const fwd = _rotateVecByQuat([0, 0, 1], st.qx, st.qy, st.qz, st.qw);
      activeIndices.push(i);
      activeItems.push({
        x: st.x,
        z: st.z,
        yaw: Math.atan2(fwd[0], fwd[2])
      });
    }
    _resolveStickCapsuleLayoutXZ(activeItems);
    const restItems = {};
    activeIndices.forEach((idx, k) => { restItems[idx] = activeItems[k]; });

    const baseStart = typeof startFrameIdx === 'number' ? startFrameIdx : 2;
    const blendStart = frames.length > baseStart + 4 ? baseStart : (frames.length > 4 ? 2 : 0);

    for (let i = 0; i < 4; i++) {
      const targetVal = targetSticks[i] === 0 ? 0 : 1;
      const st = finalStates[i];
      if (!st) continue;

      const physVal = readStickFaceFromQuat(st.qx, st.qy, st.qz, st.qw);
      const needsFlip = (physVal !== targetVal);
      const restY = _getStickRestY(targetVal);
      const rollSlight = targetVal === 0 ? _randRange(-0.06, 0.06) : 0;
      const cleanRestQ = getRestQuatForStick(targetVal, restItems[i].yaw, rollSlight);

      // 마지막 공중 체공 프레임을 찾아 착지 이전에 위치·면 뒤집기 보정 완료 (바닥에서 미끄러지지 않게 함)
      let airEnd = Math.max(blendStart + 3, Math.floor(frames.length * 0.56));
      for (let f = frames.length - 1; f >= blendStart + 3; f--) {
        const fp = frames[f] && frames[f][i];
        if (fp && fp[1] > restY + 0.11) {
          airEnd = f;
          break;
        }
      }
      const airSpan = Math.max(1, airEnd - blendStart);
      const dxRest = restItems[i].x - st.x;
      const dzRest = restItems[i].z - st.z;

      const fwdOrig = _rotateVecByQuat([0, 0, 1], st.qx, st.qy, st.qz, st.qw);
      const origYaw = Math.atan2(fwdOrig[0], fwdOrig[2]);
      let dYaw = restItems[i].yaw - origYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      const yawCorrQ = _quatFromEulerXYZ(0, dYaw, 0);

      for (let f = blendStart; f < frames.length; f++) {
        const fp = frames[f] && frames[f][i];
        if (!fp) continue;
        const airU = Math.max(0, Math.min(1, (f - blendStart + 1) / airSpan));
        const airS = airU * airU * (3 - 2 * airU);

        let curQ = { x: fp[3], y: fp[4], z: fp[5], w: fp[6] };
        if (needsFlip) {
          const curFlip = airS >= 0.9999 ? flipRollQ : _slerpQuat(identQ, flipRollQ, airS);
          curQ = _normalizeQuat(_quatMultiply(curQ, curFlip));
        }
        if (Math.abs(dYaw) > 0.005) {
          const curYawQ = airS >= 0.9999 ? yawCorrQ : _slerpQuat(identQ, yawCorrQ, airS);
          curQ = _normalizeQuat(_quatMultiply(curYawQ, curQ));
        }

        fp[0] = Math.round((fp[0] + dxRest * airS) * 1000) / 1000;
        fp[2] = Math.round((fp[2] + dzRest * airS) * 1000) / 1000;

        if (f >= airEnd) {
          const postU = Math.max(0, Math.min(1, (f - airEnd) / Math.max(1, frames.length - 1 - airEnd)));
          const postS = postU * postU * (3 - 2 * postU);
          curQ = _slerpQuat(curQ, cleanRestQ, postS);
          fp[1] = Math.round((fp[1] + (restY - fp[1]) * postS) * 1000) / 1000;
        } else {
          fp[1] = Math.round(fp[1] * 1000) / 1000;
        }

        fp[3] = Math.round(curQ.x * 1000) / 1000;
        fp[4] = Math.round(curQ.y * 1000) / 1000;
        fp[5] = Math.round(curQ.z * 1000) / 1000;
        fp[6] = Math.round(curQ.w * 1000) / 1000;
      }

      if (finalFrame && finalFrame[i]) {
        finalFrame[i] = [
          Math.round(restItems[i].x * 1000) / 1000,
          Math.round(restY * 1000) / 1000,
          Math.round(restItems[i].z * 1000) / 1000,
          Math.round(cleanRestQ.x * 1000) / 1000,
          Math.round(cleanRestQ.y * 1000) / 1000,
          Math.round(cleanRestQ.z * 1000) / 1000,
          Math.round(cleanRestQ.w * 1000) / 1000
        ];
      }
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     낙(落) 판정: 파워가 NAK_START_POWER 를 넘으면 확률이 선형 상승 (게이지 붉은 구간)
     ═══════════════════════════════════════════════════════════════ */
  const NAK_START_POWER = 80;
  const NAK_MAX_CHANCE = 0.18; // 파워 100 에서의 낙 확률 (낮춘 밸런스)

  function getNakChance(power) {
    const p = Number(power) || 0;
    if (p <= NAK_START_POWER) return 0;
    return Math.min(1, (p - NAK_START_POWER) / (100 - NAK_START_POWER)) * NAK_MAX_CHANCE;
  }

  // 낙이면 판 밖으로 날아갈 윷가락 번호 배열(1~2개), 아니면 빈 배열 (CSPRNG)
  function rollNakSticks(power) {
    const chance = getNakChance(power);
    if (chance <= 0 || _rand() >= chance) return [];
    const pool = [0, 1, 2, 3];
    for (let k = pool.length - 1; k > 0; k--) {
      const sw = Math.floor(_rand() * (k + 1));
      const t = pool[k]; pool[k] = pool[sw]; pool[sw] = t;
    }
    const count = _rand() < 0.7 ? 1 : 2;
    return pool.slice(0, count).sort((a, b) => a - b);
  }

  /* ═══════════════════════════════════════════════════════════════
     윷가락 강체 물리 시뮬레이터 (120Hz 고정 스텝 · 순차 임펄스 · 마찰/반발)
     - D형 단면의 다점 접지(둥근 면은 굴러 흔들리며 안정, 평평한 면은 안착)
     - 윷가락끼리는 캡슐(선분+반경) 충돌 → 통과/겹침 불가
     - 결과(난수)가 먼저 정해지고, 물리 시뮬레이션이 그 결과와 일치할 때까지 초기 조건을 재추첨
     ═══════════════════════════════════════════════════════════════ */
  const PHYS = {
    G: 20.0,
    DT: 1 / 120,
    REC_EVERY: 4,            // 120Hz -> 30fps 기록
    MAX_T: 4.4,
    COM_Y: 0.06,             // 무게중심: 둥근 쪽(+Y)으로 치우침 (둥근 면이 아래여도 안정)
    I_TRANS: 0.31,
    I_AXIAL: 0.021,
    WALL_X: 2.85,
    WALL_Z: 1.82,
    FLOOR_HX: 4.5,
    FLOOR_HZ: 3.2,
    OUT_X: 4.2,              // 낙으로 나간 윷가락이 시야 밖으로 완전히 벗어난 기준
    OUT_Z_MIN: -3.5,
    OUT_Z_MAX: 3.1,
    CAP_R: YUT_R,
    ITERS: 10,
    BETA: 0.2,
    SLOP: 0.004,
    MU_FLOOR: 0.55,
    MU_WOOD: 0.4,
    MU_WALL: 0.05,
    E_FLOOR: 0.32,
    E_WOOD: 0.4,
    E_WALL: 0.2,
    GATHER_FRAMES: 6,
    MAX_ATTEMPTS: 56,
    MAX_COMPUTE_MS: 380,
    OVERLAP_DIST: 0.42       // 위에서 본 두 윷가락 중심선 최소 간격 (미만이면 겹침으로 판정)
  };

  // 접지 후보점 (무게중심 기준 로컬 좌표): 양 끝·중앙 3개 단면 × (둥근 호 17점 + 평평한 면 모서리 5점)
  const _PHYS_PTS = (() => {
    const pts = [];
    [-1, 0, 1].forEach((zn) => {
      const sc = 1.0 - 0.13 * zn * zn;
      const W = YUT_R * sc;
      const fY = YUT_FLAT_OFFSET * sc;
      const z = zn * YUT_HALF_LEN;
      const add = (x, y) => pts.push(x, y - PHYS.COM_Y, z);
      add(-W * 0.90, fY); add(W * 0.90, fY); add(0, fY);
      add(-W * 0.98, fY * 0.25); add(W * 0.98, fY * 0.25);
      for (let a = 0; a <= 16; a++) {
        const ang = (-0.48 + 0.96 * a / 16) * Math.PI;
        add(W * Math.sin(ang), W * Math.cos(ang));
      }
    });
    return new Float64Array(pts);
  })();

  const PHYS_RING_PTS = 22; // 단면당 점 수 (평평한 면 5 + 호 17)

  function _makeBody() {
    return {
      px: 0, py: 0, pz: 0,
      qx: 0, qy: 0, qz: 0, qw: 1,
      vx: 0, vy: 0, vz: 0,
      wx: 0, wy: 0, wz: 0,
      r: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      iw: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      esc: false, dead: false, touch: 0,
      lastHitF: -1, lastHitW: -1
    };
  }

  function _bodyUpdateRot(b) {
    const x = b.qx, y = b.qy, z = b.qz, w = b.qw;
    const xx = x * x, yy = y * y, zz = z * z;
    const xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
    const r = b.r;
    r[0] = 1 - 2 * (yy + zz); r[1] = 2 * (xy - wz);     r[2] = 2 * (xz + wy);
    r[3] = 2 * (xy + wz);     r[4] = 1 - 2 * (xx + zz); r[5] = 2 * (yz - wx);
    r[6] = 2 * (xz - wy);     r[7] = 2 * (yz + wx);     r[8] = 1 - 2 * (xx + yy);
    // 월드 역관성: R * diag(1/Ix, 1/Iy, 1/Iz) * R^T
    const d0 = 1 / PHYS.I_TRANS, d1 = 1 / PHYS.I_TRANS, d2 = 1 / PHYS.I_AXIAL;
    const iw = b.iw;
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        iw[i * 3 + j] = r[i * 3] * d0 * r[j * 3] + r[i * 3 + 1] * d1 * r[j * 3 + 1] + r[i * 3 + 2] * d2 * r[j * 3 + 2];
      }
    }
  }

  class _YutPhysWorld {
    constructor() {
      this.bodies = [];
      this.cs = [];
      this.nc = 0;
      this.time = 0;
      this.hits = [];
    }

    _alloc() {
      if (this.nc >= this.cs.length) {
        this.cs.push({
          a: null, b: null,
          rax: 0, ray: 0, raz: 0, rbx: 0, rby: 0, rbz: 0,
          nx: 0, ny: 0, nz: 0, t1x: 0, t1y: 0, t1z: 0, t2x: 0, t2y: 0, t2z: 0,
          kn: 1, k1: 1, k2: 1, bias: 0, rest: 0, ln: 0, l1: 0, l2: 0, mu: 0.5
        });
      }
      return this.cs[this.nc++];
    }

    _relVel(c, o) {
      const a = c.a, b = c.b;
      let vx = b.vx + (b.wy * c.rbz - b.wz * c.rby);
      let vy = b.vy + (b.wz * c.rbx - b.wx * c.rbz);
      let vz = b.vz + (b.wx * c.rby - b.wy * c.rbx);
      if (a) {
        vx -= a.vx + (a.wy * c.raz - a.wz * c.ray);
        vy -= a.vy + (a.wz * c.rax - a.wx * c.raz);
        vz -= a.vz + (a.wx * c.ray - a.wy * c.rax);
      }
      o[0] = vx; o[1] = vy; o[2] = vz;
    }

    _effMass(c, dx, dy, dz) {
      let k = 1;
      const b = c.b;
      let cx = c.rby * dz - c.rbz * dy, cy = c.rbz * dx - c.rbx * dz, cz = c.rbx * dy - c.rby * dx;
      let iw = b.iw;
      k += cx * (iw[0] * cx + iw[1] * cy + iw[2] * cz) + cy * (iw[3] * cx + iw[4] * cy + iw[5] * cz) + cz * (iw[6] * cx + iw[7] * cy + iw[8] * cz);
      const a = c.a;
      if (a) {
        k += 1;
        cx = c.ray * dz - c.raz * dy; cy = c.raz * dx - c.rax * dz; cz = c.rax * dy - c.ray * dx;
        iw = a.iw;
        k += cx * (iw[0] * cx + iw[1] * cy + iw[2] * cz) + cy * (iw[3] * cx + iw[4] * cy + iw[5] * cz) + cz * (iw[6] * cx + iw[7] * cy + iw[8] * cz);
      }
      return k;
    }

    _apply(c, jx, jy, jz) {
      const b = c.b;
      b.vx += jx; b.vy += jy; b.vz += jz;
      let tx = c.rby * jz - c.rbz * jy, ty = c.rbz * jx - c.rbx * jz, tz = c.rbx * jy - c.rby * jx;
      let iw = b.iw;
      b.wx += iw[0] * tx + iw[1] * ty + iw[2] * tz;
      b.wy += iw[3] * tx + iw[4] * ty + iw[5] * tz;
      b.wz += iw[6] * tx + iw[7] * ty + iw[8] * tz;
      const a = c.a;
      if (a) {
        a.vx -= jx; a.vy -= jy; a.vz -= jz;
        tx = c.ray * jz - c.raz * jy; ty = c.raz * jx - c.rax * jz; tz = c.rax * jy - c.ray * jx;
        iw = a.iw;
        a.wx -= iw[0] * tx + iw[1] * ty + iw[2] * tz;
        a.wy -= iw[3] * tx + iw[4] * ty + iw[5] * tz;
        a.wz -= iw[6] * tx + iw[7] * ty + iw[8] * tz;
      }
    }

    // a: 상대 강체(null=고정면), b: 대상 강체, n: a -> b 방향 법선
    _contact(a, b, x, y, z, nx, ny, nz, pen, mu, e, surface) {
      const c = this._alloc();
      c.a = a; c.b = b;
      if (a) { c.rax = x - a.px; c.ray = y - a.py; c.raz = z - a.pz; }
      c.rbx = x - b.px; c.rby = y - b.py; c.rbz = z - b.pz;
      c.nx = nx; c.ny = ny; c.nz = nz;

      let ax = 1, ay = 0, az = 0;
      if (Math.abs(nx) > 0.7) { ax = 0; ay = 1; }
      let tx = ny * az - nz * ay, ty = nz * ax - nx * az, tz = nx * ay - ny * ax;
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      c.t1x = tx; c.t1y = ty; c.t1z = tz;
      c.t2x = ny * tz - nz * ty; c.t2y = nz * tx - nx * tz; c.t2z = nx * ty - ny * tx;

      const rv = this._rv || (this._rv = [0, 0, 0]);
      this._relVel(c, rv);
      const vn0 = rv[0] * nx + rv[1] * ny + rv[2] * nz;
      c.rest = vn0 < -1.0 ? -e * vn0 : 0;
      c.bias = Math.min(PHYS.BETA / PHYS.DT * Math.max(0, pen - PHYS.SLOP), 2.0);
      c.kn = this._effMass(c, nx, ny, nz);
      c.k1 = this._effMass(c, c.t1x, c.t1y, c.t1z);
      c.k2 = this._effMass(c, c.t2x, c.t2y, c.t2z);
      c.ln = 0; c.l1 = 0; c.l2 = 0;
      c.mu = mu;

      if (vn0 < -1.0 && surface) {
        const key = surface === 'felt' ? 'lastHitF' : 'lastHitW';
        if (this.time - b[key] > 0.07 || b[key] < 0) {
          b[key] = this.time;
          this.hits.push({ t: this.time, vel: Math.max(0.15, Math.min(1, -vn0 / 10)), surface });
        }
      }
    }

    step() {
      const dt = PHYS.DT;
      const bodies = this.bodies;
      const n = bodies.length;
      this.nc = 0;

      for (let i = 0; i < n; i++) {
        const b = bodies[i];
        if (b.dead) continue;
        b.vy -= PHYS.G * dt;
        _bodyUpdateRot(b);
        b.touch = 0;
      }

      // 1) 바닥·벽 접점
      const pts = _PHYS_PTS;
      const np = pts.length / 3;
      for (let i = 0; i < n; i++) {
        const b = bodies[i];
        if (b.dead) continue;
        const r = b.r;
        const nearFloor = b.py < 1.05;
        const nearWall = !b.esc && (Math.abs(b.px) > PHYS.WALL_X - 1.05 || Math.abs(b.pz) > PHYS.WALL_Z - 1.05);
        if (!nearFloor && !nearWall) continue;
        const onFloorArea = Math.abs(b.px) < PHYS.FLOOR_HX + 1 && Math.abs(b.pz) < PHYS.FLOOR_HZ + 1;
        for (let k = 0; k < np; k++) {
          const lx = pts[k * 3], ly = pts[k * 3 + 1], lz = pts[k * 3 + 2];
          const x = b.px + r[0] * lx + r[1] * ly + r[2] * lz;
          const y = b.py + r[3] * lx + r[4] * ly + r[5] * lz;
          const z = b.pz + r[6] * lx + r[7] * ly + r[8] * lz;
          // 바닥 접점: 평평한 면 모서리·호의 양 끝점만 이산점으로 사용 (호 내부는 아래의 해석적 최저점으로 처리)
          const kk = k % PHYS_RING_PTS;
          if (nearFloor && y < 0 && (kk <= 5 || kk === PHYS_RING_PTS - 1) && onFloorArea && Math.abs(x) < PHYS.FLOOR_HX && Math.abs(z) < PHYS.FLOOR_HZ) {
            this._contact(null, b, x, y, z, 0, 1, 0, -y, PHYS.MU_FLOOR, PHYS.E_FLOOR, 'felt');
            b.touch++;
          }
          if (nearWall) {
            if (x > PHYS.WALL_X) this._contact(null, b, x, y, z, -1, 0, 0, x - PHYS.WALL_X, PHYS.MU_WALL, PHYS.E_WALL, 'wood');
            else if (x < -PHYS.WALL_X) this._contact(null, b, x, y, z, 1, 0, 0, -PHYS.WALL_X - x, PHYS.MU_WALL, PHYS.E_WALL, 'wood');
            if (z > PHYS.WALL_Z) this._contact(null, b, x, y, z, 0, 0, -1, z - PHYS.WALL_Z, PHYS.MU_WALL, PHYS.E_WALL, 'wood');
            else if (z < -PHYS.WALL_Z) this._contact(null, b, x, y, z, 0, 0, 1, -PHYS.WALL_Z - z, PHYS.MU_WALL, PHYS.E_WALL, 'wood');
          }
        }

        // 둥근 면(호)의 해석적 최저점 -> 면이 매끄럽게 굴러 흔들리다 평평한 면이 위로 오며 안정
        if (nearFloor && onFloorArea) {
          for (let ring = -1; ring <= 1; ring++) {
            const sc = 1.0 - 0.13 * ring * ring;
            const W = YUT_R * sc;
            const sx = -r[3], sy = -r[4];
            const nrm = Math.hypot(sx, sy);
            if (nrm < 1e-6) continue;
            const ang = Math.atan2(sx, sy);
            if (Math.abs(ang) > 0.48 * Math.PI) continue;
            const lx = W * Math.sin(ang);
            const ly = W * Math.cos(ang) - PHYS.COM_Y;
            const lz = ring * YUT_HALF_LEN;
            const y = b.py + r[3] * lx + r[4] * ly + r[5] * lz;
            if (y >= 0) continue;
            const x = b.px + r[0] * lx + r[1] * ly + r[2] * lz;
            const z = b.pz + r[6] * lx + r[7] * ly + r[8] * lz;
            if (Math.abs(x) < PHYS.FLOOR_HX && Math.abs(z) < PHYS.FLOOR_HZ) {
              this._contact(null, b, x, y, z, 0, 1, 0, -y, PHYS.MU_FLOOR, PHYS.E_FLOOR, 'felt');
              b.touch++;
            }
          }
        }
      }

      // 2) 윷가락끼리 캡슐 충돌 (중심선 = 호의 중심축)
      const segHalf = YUT_CAP_HALF_SEG;
      const twoR = PHYS.CAP_R * 2;
      for (let i = 0; i < n; i++) {
        const A = bodies[i];
        if (A.dead) continue;
        for (let j = i + 1; j < n; j++) {
          const B = bodies[j];
          if (B.dead) continue;
          if (Math.abs(A.px - B.px) > 2.4 || Math.abs(A.pz - B.pz) > 2.4 || Math.abs(A.py - B.py) > 2.4) continue;
          const ra = A.r, rb = B.r;
          const aox = A.px - PHYS.COM_Y * ra[1], aoy = A.py - PHYS.COM_Y * ra[4], aoz = A.pz - PHYS.COM_Y * ra[7];
          const box = B.px - PHYS.COM_Y * rb[1], boy = B.py - PHYS.COM_Y * rb[4], boz = B.pz - PHYS.COM_Y * rb[7];
          const adx = ra[2] * segHalf, ady = ra[5] * segHalf, adz = ra[8] * segHalf;
          const bdx = rb[2] * segHalf, bdy = rb[5] * segHalf, bdz = rb[8] * segHalf;
          const res = _closestPtsSegments3D(
            [aox - adx, aoy - ady, aoz - adz], [aox + adx, aoy + ady, aoz + adz],
            [box - bdx, boy - bdy, boz - bdz], [box + bdx, boy + bdy, boz + bdz]
          );
          if (res.dist < twoR) {
            let nx = 0, ny = 1, nz = 0;
            if (res.dist > 1e-5) { nx = res.dx / res.dist; ny = res.dy / res.dist; nz = res.dz / res.dist; }
            const mx = (res.c1[0] + res.c2[0]) * 0.5, my = (res.c1[1] + res.c2[1]) * 0.5, mz = (res.c1[2] + res.c2[2]) * 0.5;
            this._contact(A, B, mx, my, mz, nx, ny, nz, twoR - res.dist, PHYS.MU_WOOD, PHYS.E_WOOD, 'wood');
          }
        }
      }

      // 3) 속도 해소 (순차 임펄스)
      const rv = this._rv || (this._rv = [0, 0, 0]);
      for (let it = 0; it < PHYS.ITERS; it++) {
        for (let k = 0; k < this.nc; k++) {
          const c = this.cs[k];
          this._relVel(c, rv);
          const vn = rv[0] * c.nx + rv[1] * c.ny + rv[2] * c.nz;
          const target = c.bias > c.rest ? c.bias : c.rest;
          let dl = (target - vn) / c.kn;
          let nl = c.ln + dl;
          if (nl < 0) nl = 0;
          dl = nl - c.ln;
          c.ln = nl;
          if (dl !== 0) this._apply(c, c.nx * dl, c.ny * dl, c.nz * dl);

          const maxF = c.mu * c.ln;
          this._relVel(c, rv);
          let vt = rv[0] * c.t1x + rv[1] * c.t1y + rv[2] * c.t1z;
          let d1 = -vt / c.k1;
          let n1 = c.l1 + d1;
          if (n1 > maxF) n1 = maxF; else if (n1 < -maxF) n1 = -maxF;
          d1 = n1 - c.l1; c.l1 = n1;
          if (d1 !== 0) this._apply(c, c.t1x * d1, c.t1y * d1, c.t1z * d1);

          this._relVel(c, rv);
          vt = rv[0] * c.t2x + rv[1] * c.t2y + rv[2] * c.t2z;
          let d2 = -vt / c.k2;
          let n2 = c.l2 + d2;
          if (n2 > maxF) n2 = maxF; else if (n2 < -maxF) n2 = -maxF;
          d2 = n2 - c.l2; c.l2 = n2;
          if (d2 !== 0) this._apply(c, c.t2x * d2, c.t2y * d2, c.t2z * d2);
        }
      }

      // 4) 위치·자세 적분 및 감쇠
      for (let i = 0; i < n; i++) {
        const b = bodies[i];
        if (b.dead) continue;
        b.px += b.vx * dt; b.py += b.vy * dt; b.pz += b.vz * dt;

        const ox = b.wx, oy = b.wy, oz = b.wz;
        const dqx = ox * b.qw + oy * b.qz - oz * b.qy;
        const dqy = -ox * b.qz + oy * b.qw + oz * b.qx;
        const dqz = ox * b.qy - oy * b.qx + oz * b.qw;
        const dqw = -ox * b.qx - oy * b.qy - oz * b.qz;
        b.qx += 0.5 * dt * dqx; b.qy += 0.5 * dt * dqy; b.qz += 0.5 * dt * dqz; b.qw += 0.5 * dt * dqw;
        const ql = Math.hypot(b.qx, b.qy, b.qz, b.qw) || 1;
        b.qx /= ql; b.qy /= ql; b.qz /= ql; b.qw /= ql;

        if (b.touch > 0) {
          b.wx *= 0.96; b.wy *= 0.95; b.wz *= 0.96;
          b.vx *= 0.997; b.vz *= 0.997;
        } else {
          b.wx *= 0.9995; b.wy *= 0.9995; b.wz *= 0.9995;
        }

        if (b.py < -2.5) b.dead = true;
        if (b.esc && (Math.abs(b.px) > PHYS.OUT_X || b.pz < PHYS.OUT_Z_MIN || b.pz > PHYS.OUT_Z_MAX)) b.dead = true;
      }
      this.time += dt;
    }
  }

  function _bodyOrigin(b) {
    return [
      b.px - PHYS.COM_Y * b.r[1],
      b.py - PHYS.COM_Y * b.r[4],
      b.pz - PHYS.COM_Y * b.r[7]
    ];
  }

  function _snapWorld(world) {
    const fp = {};
    for (let i = 0; i < world.bodies.length; i++) {
      const b = world.bodies[i];
      _bodyUpdateRot(b);
      const o = _bodyOrigin(b);
      fp[i] = [
        Math.round(Math.max(-9, Math.min(9, o[0])) * 1000) / 1000,
        Math.round(Math.max(-3, o[1]) * 1000) / 1000,
        Math.round(Math.max(-9, Math.min(9, o[2])) * 1000) / 1000,
        Math.round(b.qx * 1000) / 1000,
        Math.round(b.qy * 1000) / 1000,
        Math.round(b.qz * 1000) / 1000,
        Math.round(b.qw * 1000) / 1000
      ];
    }
    return fp;
  }

  function _paramQuat(p) {
    return _normalizeQuat(_quatMultiply(_quatFromEulerXYZ(0, p.yaw, 0), _quatFromEulerXYZ(p.pitch || 0, 0, p.roll)));
  }

  // 한 번의 던지기 시도 (초기 조건 params -> 정지할 때까지 시뮬레이션)
  function _simulateAttempt(params, escSet) {
    const world = new _YutPhysWorld();
    for (let i = 0; i < 4; i++) {
      const p = params[i];
      const b = _makeBody();
      const q = _paramQuat(p);
      b.qx = q.x; b.qy = q.y; b.qz = q.z; b.qw = q.w;
      _bodyUpdateRot(b);
      b.px = p.x + PHYS.COM_Y * b.r[1];
      b.py = p.y + PHYS.COM_Y * b.r[4];
      b.pz = p.z + PHYS.COM_Y * b.r[7];
      b.vx = p.vx; b.vy = p.vy; b.vz = p.vz;
      b.wx = p.wx; b.wy = p.wy; b.wz = p.wz;
      b.esc = escSet.has(i);
      world.bodies.push(b);
    }

    const frames = [_snapWorld(world)];
    const maxSteps = Math.round(PHYS.MAX_T / PHYS.DT);
    let step = 0;
    let calm = 0;
    while (step < maxSteps) {
      world.step();
      step++;
      if (step % PHYS.REC_EVERY === 0) frames.push(_snapWorld(world));

      let moving = false;
      for (let i = 0; i < 4; i++) {
        const b = world.bodies[i];
        if (b.dead) continue;
        if (Math.hypot(b.vx, b.vy, b.vz) > 0.12 || Math.hypot(b.wx, b.wy, b.wz) > 0.58) { moving = true; break; }
      }
      calm = moving ? 0 : calm + 1;
      if (calm >= 24 && world.time > 0.4) break;
    }
    if (step % PHYS.REC_EVERY !== 0) frames.push(_snapWorld(world));
    return { world, frames, hits: world.hits };
  }

  function _isOutOfSight(b) {
    return b.dead && (Math.abs(b.px) > PHYS.OUT_X - 0.01 || b.pz < PHYS.OUT_Z_MIN + 0.01 || b.pz > PHYS.OUT_Z_MAX - 0.01);
  }

  // 시뮬레이션 결과 평가: 난수로 확정된 앞/뒤 일치 · 평평하게 안착 · 판 안 · 서로 겹침 없음 · (낙) 판 밖으로 퇴장
  function _evalAttempt(sim, targetSticks, escSet) {
    const bad = new Set();
    const geomBad = new Set(); // 위치/겹침/기울어짐 등 기하 불량 (face만 틀린 경우는 제외)
    const bodies = sim.world.bodies;
    const tips = YUT_HALF_LEN * 0.9;
    for (let i = 0; i < 4; i++) {
      const b = bodies[i];
      _bodyUpdateRot(b);
      if (escSet.has(i)) {
        if (!_isOutOfSight(b)) { bad.add(i); geomBad.add(i); }
        continue;
      }
      if (b.dead) { bad.add(i); geomBad.add(i); continue; }
      const upY = b.r[4];
      const fwdY = b.r[5];
      const face = upY >= 0 ? 1 : 0;
      const want = targetSticks[i] === 0 ? 0 : 1;
      if (Math.abs(upY) < 0.93 || Math.abs(fwdY) > 0.12) { bad.add(i); geomBad.add(i); continue; }
      const ex = Math.abs(b.r[2]) * tips, ez = Math.abs(b.r[8]) * tips;
      if (Math.abs(b.px) + ex > PHYS.WALL_X + 0.1 || Math.abs(b.pz) + ez > PHYS.WALL_Z + 0.1) { bad.add(i); geomBad.add(i); continue; }
      if (face !== want) bad.add(i);
    }
    for (let i = 0; i < 4; i++) {
      if (escSet.has(i) || geomBad.has(i)) continue;
      for (let j = i + 1; j < 4; j++) {
        if (escSet.has(j) || geomBad.has(j)) continue;
        const A = bodies[i], B = bodies[j];
        const ax = A.r[2] * tips, az = A.r[8] * tips;
        const bx = B.r[2] * tips, bz = B.r[8] * tips;
        const res = _closestPtsSegments3D(
          [A.px - ax, 0, A.pz - az], [A.px + ax, 0, A.pz + az],
          [B.px - bx, 0, B.pz - bz], [B.px + bx, 0, B.pz + bz]
        );
        if (res.dist < PHYS.OVERLAP_DIST) {
          const pick = _rand() < 0.5 ? i : j;
          bad.add(pick);
          geomBad.add(pick);
        }
      }
    }
    return { bad, geomBad };
  }

  // 윷가락 하나의 던지기 초기 조건: 가운데 한 뭉치(±0.42 반경)에 부채꼴로 모여 섞인 뒤 사방으로 막 던져지도록 설정
  // (파워는 높이·속도·회전 모션만 바꾸며, 결과 난수와는 독립)
  function _genStickParams(i, pr, isEsc, sectorIdx, throwTwist) {
    const flipZ = (typeof throwTwist === 'number' && throwTwist >= 0) ? 1 : -1;
    const handYaw = (typeof throwTwist === 'number') ? Math.sin(throwTwist * 1.7) * 0.34 : 0;
    const slot = sectorIdx - 1.5; // -1.5, -0.5, +0.5, +1.5
    const altSign = (sectorIdx % 2 === 0 ? -1 : 1) * flipZ;

    // 가운데 쥔 뭉치: 반경 ±0.36 중앙으로 엇갈려 모여 출발 직후 서로 튕기지 않고 부채꼴로 흩어짐
    const localX = slot * 0.24 + _randRange(-0.03, 0.03);
    const localZ = altSign * 0.14 + _randRange(-0.03, 0.03);
    const cs = Math.cos(handYaw), sn = Math.sin(handYaw);

    const p = {
      x: localX * cs + localZ * sn,
      y: 0.78 + 0.26 * pr + (sectorIdx % 2 === 0 ? -0.06 : 0.14) + _randRange(-0.03, 0.03),
      z: 0.18 + (-localX * sn + localZ * cs),
      yaw: handYaw + slot * 0.24 + _randRange(-0.18, 0.18),
      pitch: _randRange(-0.28, 0.28),
      roll: _randRange(-Math.PI, Math.PI),
      vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0
    };
    const spinSign = _rand() > 0.5 ? 1 : -1;
    p.wz = spinSign * (7 + 21 * pr) * _randRange(0.75, 1.25);
    p.wx = (_rand() > 0.5 ? 1 : -1) * _randRange(1.8, 4.2) * (0.45 + 0.70 * pr);
    p.wy = (_rand() > 0.5 ? 1 : -1) * _randRange(0.8, 2.0) * (0.45 + 0.70 * pr);

    if (!isEsc) {
      p.vy = (3.4 + 3.6 * pr) * _randRange(0.90, 1.10);
      const targetX = slot * 1.14 + _randRange(-0.14, 0.14);
      const targetZ = altSign * _randRange(0.18, 0.58);
      const tSpan = ((p.vy + Math.sqrt(p.vy * p.vy + 2 * PHYS.G * p.y)) / PHYS.G) * 1.45 + 0.22;
      p.vx = (targetX - p.x) / tSpan;
      p.vz = (targetZ - p.z) / tSpan;
    } else {
      // 낙: 가운데서 사방(좌/우/위/아래 화면 밖)으로 힘껏 튀어 나감
      const dirs = [[-1, 0], [1, 0], [0, 1], [0, -1]];
      const d = dirs[sectorIdx % 4];
      const ang = _randRange(-0.35, 0.35);
      const dx = d[0] * Math.cos(ang) - d[1] * Math.sin(ang);
      const dz = d[0] * Math.sin(ang) + d[1] * Math.cos(ang);
      const speed = (7.0 + 2.5 * pr) * _randRange(0.95, 1.15);
      p.vx = dx * speed;
      p.vz = dz * speed;
      p.vy = 3.4 + 3.0 * pr + _randRange(0, 1.0);
    }
    return p;
  }

  // 가운데로 모인 직후 릴리즈 시 윷가락끼리 겹친 채 시작하지 않도록 3D 캡슐 간격 확보
  // lockedMask가 있으면 이미 확정된 윷가락은 건드리지 않고 새 윷가락만 밀어냄
  function _separateClusterPoses(params, movableSet) {
    const minDist = PHYS.CAP_R * 2 + 0.04;
    const halfSeg = YUT_CAP_HALF_SEG;
    const fwds = params.map((p) => {
      const q = _paramQuat(p);
      return _rotateVecByQuat([0, 0, 1], q.x, q.y, q.z, q.w);
    });
    for (let pass = 0; pass < 14; pass++) {
      let moved = false;
      for (let i = 0; i < 4; i++) {
        for (let j = i + 1; j < 4; j++) {
          const moveI = !movableSet || movableSet.has(i);
          const moveJ = !movableSet || movableSet.has(j);
          if (!moveI && !moveJ) continue;
          const A = params[i], B = params[j];
          const fa = fwds[i], fb = fwds[j];
          const res = _closestPtsSegments3D(
            [A.x - fa[0] * halfSeg, A.y - fa[1] * halfSeg, A.z - fa[2] * halfSeg],
            [A.x + fa[0] * halfSeg, A.y + fa[1] * halfSeg, A.z + fa[2] * halfSeg],
            [B.x - fb[0] * halfSeg, B.y - fb[1] * halfSeg, B.z - fb[2] * halfSeg],
            [B.x + fb[0] * halfSeg, B.y + fb[1] * halfSeg, B.z + fb[2] * halfSeg]
          );
          if (res.dist < minDist) {
            moved = true;
            let nx = 0, ny = 1, nz = 0;
            if (res.dist > 1e-4) { nx = res.dx / res.dist; ny = res.dy / res.dist; nz = res.dz / res.dist; }
            else { nx = (i % 2 === 0 ? -1 : 1) * 0.4; ny = 0.9; nz = 0; }
            const need = minDist - res.dist + 0.01;
            const wI = moveI ? (moveJ ? 0.5 : 1.0) : 0;
            const wJ = moveJ ? (moveI ? 0.5 : 1.0) : 0;
            if (wI > 0) {
              A.x -= nx * need * wI;
              A.y = Math.max(0.45, A.y - ny * need * wI);
              A.z -= nz * need * wI;
            }
            if (wJ > 0) {
              B.x += nx * need * wJ;
              B.y = Math.max(0.45, B.y + ny * need * wJ);
              B.z += nz * need * wJ;
            }
          }
        }
      }
      if (!moved) break;
    }
  }

  function _poseToFull(sp, idx) {
    const s = sp || { x: (idx - 1.5) * 0.72, y: _getStickRestY(1), z: 0, yaw: 0, roll: 0 };
    let q;
    if (typeof s.qx === 'number') q = { x: s.qx, y: s.qy, z: s.qz, w: s.qw };
    else q = getRestQuatForStick(s.roll === Math.PI ? 0 : 1, s.yaw || 0, 0);
    return { x: s.x, y: s.y, z: s.z, q };
  }

  /**
   * 물리 기반 윷 던지기 궤적 생성
   *  1) 원래 있던 자리에서 가운데로 회오리치며 섞여 모임(gather & mix)
   *  2) 파워에 따른 초기 속도·3축 회전으로 막 던져짐 -> 강체 물리 시뮬레이션
   *  3) 난수로 확정된 앞/뒤와 일치(겹침 없음)할 때까지 초기 조건 재추첨
   * 반환: { frames(30fps), impacts, escaped }
   */
  function _generatePhysicsThrow(startPoses, targetSticks, power, escapedList) {
    const pr = Math.max(0, Math.min(1, ((Number(power) || 50) - 5) / 95));
    const escSet = new Set((escapedList || []).filter((v) => v >= 0 && v < 4));
    const sectors = [0, 1, 2, 3];
    for (let k = sectors.length - 1; k > 0; k--) {
      const sw = Math.floor(_rand() * (k + 1));
      const t = sectors[k]; sectors[k] = sectors[sw]; sectors[sw] = t;
    }
    const throwTwist = _randRange(-Math.PI, Math.PI);

    const params = [];
    for (let i = 0; i < 4; i++) params[i] = _genStickParams(i, pr, escSet.has(i), sectors[i], throwTwist);
    _separateClusterPoses(params, null);

    let best = null;
    let tries = 0;
    const tStart = Date.now();
    for (let attempt = 0; attempt < PHYS.MAX_ATTEMPTS; attempt++) {
      if (best && Date.now() - tStart > PHYS.MAX_COMPUTE_MS) break; // 느린 기기 보호: 시간 초과 시 보정 폴백
      tries++;
      const sim = _simulateAttempt(params, escSet);
      const ev = _evalAttempt(sim, targetSticks, escSet);
      if (!best || ev.bad.size < best.ev.bad.size) best = { sim, ev };
      if (ev.bad.size === 0) break;
      ev.bad.forEach((i) => {
        if (!ev.geomBad.has(i) && attempt < 18) {
          // 위치/안착이 양호한데 앞·뒷면만 다른 경우: 궤적은 유지하고 초기 roll만 뒤집어 빠른 수렴
          params[i].roll += Math.PI + _randRange(-0.22, 0.22);
        } else {
          params[i] = _genStickParams(i, pr, escSet.has(i), sectors[i], throwTwist);
        }
      });
      _separateClusterPoses(params, ev.geomBad);
      if (attempt >= 22 && attempt % 6 === 0) {
        for (let i = 0; i < 4; i++) params[i] = _genStickParams(i, pr, escSet.has(i), sectors[i], throwTwist);
        _separateClusterPoses(params, null);
      }
    }

    // 원래 있던 자리 -> 가운데로 섞여 모이는 구간 (회전·회오리 호를 그리며 중심에서 뒤섞임)
    const G = PHYS.GATHER_FRAMES;
    const frames = [];
    const starts = [];
    const handQ = [];
    const mixQ = [];
    const swirlDir = _rand() > 0.5 ? 1 : -1;
    let cx = 0, cz = 0;
    for (let i = 0; i < 4; i++) {
      starts.push(_poseToFull(startPoses && startPoses[i], i));
      const p = params[i];
      cx += p.x * 0.25;
      cz += p.z * 0.25;
      handQ.push(_paramQuat(p));
      // 모이는 중간에 공중에서 한 번 뒤집히며 섞이도록 중간 자세 생성
      const midDelta = _quatFromEulerXYZ(
        _randRange(-1.4, 1.4),
        _randRange(-1.8, 1.8),
        (_rand() > 0.5 ? 1 : -1) * _randRange(1.6, 2.8)
      );
      mixQ.push(_normalizeQuat(_quatMultiply(handQ[i], midDelta)));
    }
    for (let f = 0; f < G; f++) {
      const u = f / G;
      // 떼자마자 지연 없이 가운데로 빠르게 긁어모이며 투척 속도로 매끄럽게 가속
      const e = u * (0.60 + 0.40 * u);
      const bump = Math.sin(u * Math.PI);
      const fp = {};
      for (let i = 0; i < 4; i++) {
        const s = starts[i], p = params[i];
        const bx = s.x + (p.x - s.x) * e;
        const bz = s.z + (p.z - s.z) * e;
        const by = s.y + (p.y - s.y) * e;
        // 중심(cx, cz)을 향해 안쪽으로 끌어당기며 소용돌이치듯 섞이는 오프셋 (u=0, u=1에서 0)
        const pull = 1 - 0.36 * bump;
        const dx = (bx - cx) * pull;
        const dz = (bz - cz) * pull;
        const swAng = swirlDir * bump * (0.95 + (i % 2) * 0.30);
        const cs = Math.cos(swAng), sn = Math.sin(swAng);
        const px = cx + dx * cs - dz * sn;
        const pz = cz + dx * sn + dz * cs;
        const arcH = 0.08 + (sectors[i] % 2) * 0.06;
        const py = by + bump * arcH;
        const baseQ = _slerpQuat(s.q, handQ[i], e);
        const q = _slerpQuat(baseQ, mixQ[i], bump * 0.65);
        fp[i] = [
          Math.round(px * 1000) / 1000,
          Math.round(py * 1000) / 1000,
          Math.round(pz * 1000) / 1000,
          Math.round(q.x * 1000) / 1000, Math.round(q.y * 1000) / 1000,
          Math.round(q.z * 1000) / 1000, Math.round(q.w * 1000) / 1000
        ];
      }
      frames.push(fp);
    }

    const simFrames = best.sim.frames;
    for (let f = 0; f < simFrames.length; f++) frames.push(simFrames[f]);
    // 마지막 자세 잠깐 유지 (정지 후 결과 확인 시간)
    const lastFp = simFrames[simFrames.length - 1];
    for (let h = 0; h < 4; h++) {
      const copy = {};
      for (let i = 0; i < 4; i++) copy[i] = lastFp[i].slice();
      frames.push(copy);
    }

    const tOff = G / 30;
    const impacts = best.sim.hits.map((h) => ({
      t: Number((h.t + tOff).toFixed(3)),
      vel: Number(h.vel.toFixed(2)),
      surface: h.surface
    })).slice(0, 20);

    // 최후의 보루: 제한 시도 내 불일치가 남으면 공중 보정으로 결과만 강제 일치
    if (best.ev.bad.size > 0) {
      const finalStates = [];
      for (let i = 0; i < 4; i++) {
        const b = best.sim.world.bodies[i];
        if (escSet.has(i) || b.dead) { finalStates[i] = null; continue; }
        const o = _bodyOrigin(b);
        finalStates[i] = { x: o[0], y: o[1], z: o[2], qx: b.qx, qy: b.qy, qz: b.qz, qw: b.qw };
      }
      _remapThrowFrames(frames, finalStates, targetSticks, G + 1);
    }

    return { frames, impacts, escaped: Array.from(escSet), attempts: tries, unresolved: best.ev.bad.size };
  }

  /* ═══════════════════════════════════════════════════════════════
     전통 멍석 매트 & 참나무/자작나무 윷가락 PBR 텍스처
     ═══════════════════════════════════════════════════════════════ */
  function _createMeongseokMatTextures(THREE) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');

    // 차분하고 포근한 전통 볏짚 멍석 베이스 (눈부신 과노출 방지)
    const g = ctx.createRadialGradient(256, 256, 30, 256, 256, 340);
    g.addColorStop(0, '#cea866');
    g.addColorStop(0.68, '#be9550');
    g.addColorStop(1, '#a37b3b');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);

    // 촘촘한 멍석 가로 짚단 결 & 세로 날실 엮음 (풀블리드 캔버스용)
    let seed = 2026;
    const nextN = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let y = 0; y < 512; y += 5) {
      const shade = nextN() > 0.5 ? 'rgba(255, 234, 186, 0.14)' : 'rgba(104, 68, 22, 0.15)';
      ctx.fillStyle = shade;
      ctx.fillRect(0, y, 512, 3);
    }
    for (let x = 24; x < 512; x += 34) {
      ctx.fillStyle = 'rgba(88, 56, 18, 0.22)';
      ctx.fillRect(x, 0, 2.5, 512);
      ctx.fillStyle = 'rgba(255, 236, 192, 0.10)';
      ctx.fillRect(x + 2.5, 0, 1.5, 512);
    }

    const mapTex = new THREE.CanvasTexture(c);
    mapTex.wrapS = THREE.RepeatWrapping;
    mapTex.wrapT = THREE.RepeatWrapping;
    mapTex.repeat.set(2, 1.5);
    mapTex.anisotropy = 4;
    if (THREE.sRGBEncoding) mapTex.encoding = THREE.sRGBEncoding;

    // 멍석 직조 범프맵
    const bc = document.createElement('canvas');
    bc.width = 256;
    bc.height = 256;
    const bctx = bc.getContext('2d');
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 3) {
      const v = (y % 6 === 0) ? 156 : 102;
      bctx.fillStyle = `rgb(${v},${v},${v})`;
      bctx.fillRect(0, y, 256, 2);
    }
    const bumpTex = new THREE.CanvasTexture(bc);
    bumpTex.wrapS = THREE.RepeatWrapping;
    bumpTex.wrapT = THREE.RepeatWrapping;
    bumpTex.repeat.set(4, 3);

    return { mapTex, bumpTex };
  }

  function _createStickRoundWoodTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const ctx = c.getContext('2d');

    // 따뜻한 황토빛/밤나무 원목 둥근 등면 (모든 윷가락 둥근면에 × × × 각인)
    const grad = ctx.createLinearGradient(0, 0, 256, 0);
    grad.addColorStop(0, '#9d5b24');
    grad.addColorStop(0.18, '#b97233');
    grad.addColorStop(0.5, '#cc843f');
    grad.addColorStop(0.82, '#b97233');
    grad.addColorStop(1, '#9d5b24');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 512);

    // 부드럽고 깔끔한 세로 나뭇결
    const stripes = [38, 82, 128, 174, 218];
    stripes.forEach((sx, idx) => {
      ctx.strokeStyle = idx % 2 === 0 ? 'rgba(72, 34, 10, 0.18)' : 'rgba(242, 190, 124, 0.15)';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      for (let y = 32; y <= 512; y += 64) {
        ctx.lineTo(sx + Math.sin(y * 0.015 + idx) * 6, y);
      }
      ctx.stroke();
    });

    // 둥근 아치 UV 비율 보정(u축 ~1.35배)으로 정사각 × × × 표현
    const drawCrispX = (cx, cy, color, r) => {
      const rx = r * 1.35;
      const ry = r;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = color;
      ctx.lineWidth = 9.5;
      ctx.beginPath();
      ctx.moveTo(cx - rx, cy - ry);
      ctx.lineTo(cx + rx, cy + ry);
      ctx.moveTo(cx + rx, cy - ry);
      ctx.lineTo(cx - rx, cy + ry);
      ctx.stroke();
      ctx.restore();
    };

    [118, 256, 394].forEach(yp => drawCrispX(128, yp, '#241005', 16));

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function _createStickEndCapTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#9b5c28';
    ctx.fillRect(0, 0, 128, 128);

    // 은은한 나이테 결 (검정 테두리 없음)
    ctx.strokeStyle = 'rgba(72, 36, 12, 0.25)';
    ctx.lineWidth = 3;
    [22, 40, 56].forEach(r => {
      ctx.beginPath();
      ctx.arc(64, 96, r, Math.PI, Math.PI * 2);
      ctx.stroke();
    });

    const tex = new THREE.CanvasTexture(c);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function _createStickShadowTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 64);
    const g = ctx.createRadialGradient(128, 32, 8, 128, 32, 118);
    g.addColorStop(0, 'rgba(34, 18, 4, 0.48)');
    g.addColorStop(0.55, 'rgba(34, 18, 4, 0.24)');
    g.addColorStop(1, 'rgba(34, 18, 4, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(128, 32, 116, 24, 0, 0, Math.PI * 2);
    ctx.fill();
    return new THREE.CanvasTexture(c);
  }

  function _createStickFlatFaceTexture(THREE, isBackdoStick) {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 512;
    const ctx = c.getContext('2d');

    // 평평한 배면 (1~3번: 민무늬 원목, 0번 빽도: 정중앙 × 표시)
    const g = ctx.createLinearGradient(0, 0, 160, 0);
    g.addColorStop(0, '#ae692e');
    g.addColorStop(0.18, '#c57f3d');
    g.addColorStop(0.5, '#d28b47');
    g.addColorStop(0.82, '#c57f3d');
    g.addColorStop(1, '#ae692e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 160, 512);

    [28, 56, 80, 104, 132].forEach((lx, idx) => {
      ctx.strokeStyle = idx % 2 === 0 ? 'rgba(72, 34, 8, 0.16)' : 'rgba(242, 194, 132, 0.14)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(lx, 10);
      for (let y = 32; y <= 502; y += 64) {
        ctx.lineTo(lx + Math.sin(y * 0.014 + idx) * 3.5, y);
      }
      ctx.stroke();
    });

    if (isBackdoStick) {
      // 빽도 표식: 평평한 배면 정중앙에 둥근 등면의 × 각인과 동일한 색(#241005)·굵기
      // (배면 UV는 가로가 더 촘촘하므로 가로 반경을 1.55배로 보정해 정사각 ×로 보이게 함)
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#241005';
      ctx.lineWidth = 9.5;
      const cx = 80, cy = 256, ry = 16, rx = ry * 1.55;
      ctx.beginPath();
      ctx.moveTo(cx - rx, cy - ry);
      ctx.lineTo(cx + rx, cy + ry);
      ctx.moveTo(cx + rx, cy - ry);
      ctx.lineTo(cx - rx, cy + ry);
      ctx.stroke();
      ctx.restore();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // 중앙이 미세하게 볼록하고 양 끝이 깔끔하게 잘린 전통 D형 윷가락 지오메트리
  // Group 0: 둥근 등면, Group 1: 평평한 배면, Group 2: 양쪽 D형 절단 끝면
  function _createSculptedYutGeometry(THREE) {
    const positions = [];
    const uvs = [];
    const barkIndices = [];
    const bellyIndices = [];
    const capIndices = [];

    const zSteps = 24;
    const archSegs = 14;
    const flatYBase = YUT_FLAT_OFFSET;

    // 양 끝이 뾰족하지 않고 중앙에서 끝으로 갈수록 1.0 -> 0.87 완만한 배럴 곡선
    const scaleAtT = (zNorm) => 1.0 - 0.13 * (zNorm * zNorm);

    const shellRings = [];
    const bellyLeftVerts = [];
    const bellyRightVerts = [];

    const pushVert = (x, y, z, u, v) => {
      const idx = positions.length / 3;
      positions.push(x, y, z);
      uvs.push(u, v);
      return idx;
    };

    for (let s = 0; s <= zSteps; s++) {
      const frac = s / zSteps; // 0..1 (-Z..+Z)
      const zNorm = frac * 2 - 1;
      const scale = scaleAtT(zNorm);
      const z = zNorm * YUT_HALF_LEN;
      const W = YUT_R * scale;
      const H = YUT_R * scale;
      const fY = flatYBase * scale;

      const pts = [];
      pts.push([-W * 0.90, fY]);
      pts.push([-W * 0.98, fY * 0.25]);
      for (let a = 0; a <= archSegs; a++) {
        const ang = (-0.48 + (a / archSegs) * 0.96) * Math.PI;
        pts.push([W * Math.sin(ang), H * Math.cos(ang)]);
      }
      pts.push([W * 0.98, fY * 0.25]);
      pts.push([W * 0.90, fY]);

      const ringIdx = [];
      for (let k = 0; k < pts.length; k++) {
        ringIdx.push(pushVert(pts[k][0], pts[k][1], z, k / (pts.length - 1), frac));
      }
      shellRings.push(ringIdx);

      bellyLeftVerts.push(pushVert(-W * 0.90, fY, z, 0, frac));
      bellyRightVerts.push(pushVert(W * 0.90, fY, z, 1, frac));
    }

    const totalRingVerts = shellRings[0].length;
    for (let s = 0; s < zSteps; s++) {
      const r0 = shellRings[s];
      const r1 = shellRings[s + 1];
      for (let k = 0; k < totalRingVerts - 1; k++) {
        const a = r0[k], b = r0[k + 1], c = r1[k + 1], d = r1[k];
        barkIndices.push(a, d, c, a, c, b);
      }

      const bl0 = bellyLeftVerts[s], br0 = bellyRightVerts[s];
      const bl1 = bellyLeftVerts[s + 1], br1 = bellyRightVerts[s + 1];
      bellyIndices.push(bl0, br0, br1, bl0, br1, bl1);
    }

    // 양쪽 평평한 반원(D형) 목재 절단 끝면 (별도 Group 2 + 평면 노멀 분리)
    const addFlatEndCap = (zSign) => {
      const zNorm = zSign;
      const scale = scaleAtT(zNorm);
      const z = zSign * YUT_HALF_LEN;
      const W = YUT_R * scale;
      const H = YUT_R * scale;
      const fY = flatYBase * scale;
      const pts = [];
      pts.push([-W * 0.90, fY]);
      pts.push([-W * 0.98, fY * 0.25]);
      for (let a = 0; a <= archSegs; a++) {
        const ang = (-0.48 + (a / archSegs) * 0.96) * Math.PI;
        pts.push([W * Math.sin(ang), H * Math.cos(ang)]);
      }
      pts.push([W * 0.98, fY * 0.25]);
      pts.push([W * 0.90, fY]);

      const capCenter = pushVert(0, (fY + H * 0.4) * 0.5, z, 0.5, 0.5);
      const rimVerts = pts.map(pt => pushVert(
        pt[0],
        pt[1],
        z,
        0.5 + pt[0] / (W * 2.1),
        0.5 + (pt[1] - fY) / (H - fY) * 0.45
      ));
      for (let k = 0; k < rimVerts.length - 1; k++) {
        if (zSign > 0) capIndices.push(rimVerts[k], capCenter, rimVerts[k + 1]);
        else capIndices.push(rimVerts[k], rimVerts[k + 1], capCenter);
      }
      if (zSign > 0) capIndices.push(rimVerts[rimVerts.length - 1], capCenter, rimVerts[0]);
      else capIndices.push(rimVerts[rimVerts.length - 1], rimVerts[0], capCenter);
    };
    addFlatEndCap(1);
    addFlatEndCap(-1);

    const allIndices = [...barkIndices, ...bellyIndices, ...capIndices];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(allIndices);
    geo.addGroup(0, barkIndices.length, 0);
    geo.addGroup(barkIndices.length, bellyIndices.length, 1);
    geo.addGroup(barkIndices.length + bellyIndices.length, capIndices.length, 2);
    geo.computeVertexNormals();
    return geo;
  }

  /* ═══════════════════════════════════════════════════════════════
     메인 3D 윷 무대 컨트롤러 (createStage)
     ═══════════════════════════════════════════════════════════════ */
  function createStage(canvasEl, options) {
    const THREE = (typeof window !== 'undefined') ? window.THREE : null;
    if (!canvasEl || !THREE) return null;

    const opts = options || {};
    const isTransparent = Boolean(opts.transparent);

    let renderer = null;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: canvasEl,
        antialias: true,
        alpha: isTransparent,
        preserveDrawingBuffer: !isTransparent,
        powerPreference: 'high-performance'
      });
    } catch (_) {
      return null;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;
    if (THREE.ACESFilmicToneMapping) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.94;
    }

    const scene = new THREE.Scene();
    if (isTransparent) {
      renderer.setClearColor(0x000000, 0);
      scene.background = null;
    } else {
      scene.background = new THREE.Color('#b68d4a').convertSRGBToLinear();
    }

    const camera = new THREE.PerspectiveCamera(35, STAGE_ASPECT, 0.1, 40);
    camera.position.set(CAM_POS.x, CAM_POS.y, CAM_POS.z);
    camera.lookAt(CAM_TARGET.x, CAM_TARGET.y, CAM_TARGET.z);

    // 차분하고 자연스러운 실내 확산 조명 (강한 반사광 및 백화 현상 억제)
    scene.add(new THREE.AmbientLight('#f7f2e8', 0.36));
    scene.add(new THREE.HemisphereLight('#fff5e4', '#3a2614', 0.28));

    const keyLight = new THREE.DirectionalLight('#fff6e8', 0.64);
    keyLight.position.set(5.4, 9.6, -2.6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 22;
    keyLight.shadow.camera.left = -4.0;
    keyLight.shadow.camera.right = 4.0;
    keyLight.shadow.camera.top = 3.2;
    keyLight.shadow.camera.bottom = -3.2;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    keyLight.shadow.radius = 2.5;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#e8eff7', 0.18);
    fillLight.position.set(-4.8, 6.4, 3.4);
    scene.add(fillLight);

    const disposables = [];

    // 1. 전통 멍석 매트 (여백 없이 무대 풀블리드 채움)
    const { mapTex: matTex, bumpTex: matBump } = _createMeongseokMatTextures(THREE);
    const matGeo = new THREE.PlaneGeometry(9.0, 6.4);
    const matMaterial = new THREE.MeshStandardMaterial({
      map: matTex,
      bumpMap: matBump,
      bumpScale: 0.032,
      roughness: 0.96,
      metalness: 0.0
    });
    const matMesh = new THREE.Mesh(matGeo, matMaterial);
    matMesh.rotation.x = -Math.PI / 2;
    matMesh.position.set(0, 0, 0);
    matMesh.receiveShadow = true;
    matMesh.visible = !isTransparent;
    scene.add(matMesh);
    disposables.push(matTex, matBump, matGeo, matMaterial);

    // 2. 4개 3D D형 원목 윷가락 (둥근 등면=× × ×, 평평한 배면=민무늬·0번 빽도는 정중앙 ×)
    const roundWoodTex = _createStickRoundWoodTexture(THREE);
    const flatPlainTex = _createStickFlatFaceTexture(THREE, false);
    const flatBackdoTex = _createStickFlatFaceTexture(THREE, true);
    const endCapTex = _createStickEndCapTexture(THREE);
    const stickShadowTex = _createStickShadowTexture(THREE);

    const roundWoodMat = new THREE.MeshStandardMaterial({ map: roundWoodTex, roughness: 0.72, metalness: 0.0 });
    const flatPlainMat = new THREE.MeshStandardMaterial({ map: flatPlainTex, roughness: 0.66, metalness: 0.0 });
    const flatBackdoMat = new THREE.MeshStandardMaterial({ map: flatBackdoTex, roughness: 0.66, metalness: 0.0 });
    const endCapMat = new THREE.MeshStandardMaterial({ map: endCapTex, roughness: 0.76, metalness: 0.0 });

    const yutGeo = _createSculptedYutGeometry(THREE);
    const stickShadowGeo = new THREE.PlaneGeometry(YUT_R * 2.8, YUT_LEN * 1.15);
    disposables.push(
      roundWoodTex, flatPlainTex, flatBackdoTex, endCapTex, stickShadowTex,
      roundWoodMat, flatPlainMat, flatBackdoMat, endCapMat,
      yutGeo, stickShadowGeo
    );

    const stickGroups = [];
    const stickShadows = [];
    for (let i = 0; i < 4; i++) {
      const grp = new THREE.Group();
      const stickMats = [roundWoodMat, (i === 0) ? flatBackdoMat : flatPlainMat, endCapMat];
      const stickMesh = new THREE.Mesh(yutGeo, stickMats);
      stickMesh.castShadow = true;
      stickMesh.receiveShadow = true;
      grp.add(stickMesh);

      scene.add(grp);
      stickGroups.push(grp);

      const shMat = new THREE.MeshBasicMaterial({
        map: stickShadowTex,
        transparent: true,
        opacity: 0.42,
        depthWrite: false
      });
      const shMesh = new THREE.Mesh(stickShadowGeo, shMat);
      shMesh.rotation.order = 'YXZ';
      shMesh.rotation.x = -Math.PI / 2;
      scene.add(shMesh);
      stickShadows.push({ mesh: shMesh, mat: shMat });
      disposables.push(shMat);
    }

    // ── 상태 ──
    let currentSticks = [1, 0, 1, 0];
    const offstage = [false, false, false, false];
    let hasThrownOnce = false;
    let sticksVisible = !isTransparent;
    let throwAnim = null;
    let rafId = null;
    let isDestroyed = false;
    let lastW = 0;
    let lastH = 0;

    function _applySticksVisibility() {
      for (let i = 0; i < 4; i++) {
        if (stickGroups[i]) stickGroups[i].visible = sticksVisible;
        if (stickShadows[i] && stickShadows[i].mesh) stickShadows[i].mesh.visible = sticksVisible;
      }
    }

    function _syncStickShadows() {
      const baseAlpha = isTransparent ? 0.28 : 0.42;
      for (let i = 0; i < 4; i++) {
        const grp = stickGroups[i];
        const sh = stickShadows[i];
        if (!grp || !sh) continue;
        const f = _rotateVecByQuat([0, 0, 1], grp.quaternion.x, grp.quaternion.y, grp.quaternion.z, grp.quaternion.w);
        const yaw = Math.atan2(f[0], f[2]);
        const lift = Math.max(0, grp.position.y - YUT_R);
        const fade = Math.max(0.10, 1 - lift * 0.48);
        const offMat = Math.abs(grp.position.x) > 4.2 || Math.abs(grp.position.z) > 3.0 || grp.position.y < -0.15;
        sh.mesh.position.set(grp.position.x - 0.07 - lift * 0.10, 0.008, grp.position.z + 0.06 + lift * 0.06);
        sh.mesh.rotation.set(-Math.PI / 2, 0, yaw);
        sh.mesh.scale.set(1 + lift * 0.22, 1 + lift * 0.14, 1);
        sh.mat.opacity = (!sticksVisible || offMat) ? 0 : baseAlpha * fade;
      }
    }

    function _layoutIdleSticks(sticks) {
      currentSticks = Array.isArray(sticks) && sticks.length === 4 ? [...sticks] : [1, 0, 1, 0];
      for (let i = 0; i < 4; i++) {
        const val = currentSticks[i] === 0 ? 0 : 1;
        const x = (i - 1.5) * 0.72;
        const y = _getStickRestY(val);
        const q = getRestQuatForStick(val, (i - 1.5) * 0.04, 0);
        const grp = stickGroups[i];
        grp.position.set(x, y, 0);
        grp.quaternion.set(q.x, q.y, q.z, q.w);
      }
      _syncStickShadows();
    }

    function _captureLiveStartPoses() {
      const poses = [];
      for (let i = 0; i < 4; i++) {
        const grp = stickGroups[i];
        const q = grp.quaternion;
        let x = grp.position.x, y = grp.position.y, z = grp.position.z;
        if (offstage[i]) {
          // 낙으로 판 밖에 나가 있던 윷가락: 화면 가장자리 밖에서 다시 주워 오는 시작 자세
          x = Math.max(-4.4, Math.min(4.4, x));
          z = Math.max(-3.0, Math.min(3.0, z));
          y = 0.5;
          offstage[i] = false;
        }
        poses.push({ x, y, z, qx: q.x, qy: q.y, qz: q.z, qw: q.w });
      }
      return poses;
    }

    _layoutIdleSticks(currentSticks);
    _applySticksVisibility();

    const _render = () => {
      if (isDestroyed) return;
      renderer.render(scene, camera);
    };

    const resize = () => {
      if (isDestroyed || !canvasEl.parentElement) return;
      const rect = canvasEl.parentElement.getBoundingClientRect();
      const w = Math.max(140, Math.floor(rect.width));
      const h = Math.max(100, Math.floor(rect.height));
      if (lastW !== w || lastH !== h) {
        lastW = w;
        lastH = h;
        const aspect = w / h;
        const distScale = (isTransparent && aspect < 1.42) ? Math.min(1.52, 1.42 / Math.max(0.75, aspect)) : 1.0;
        renderer.setSize(w, h, false);
        camera.aspect = aspect;
        camera.position.set(CAM_POS.x, CAM_POS.y * distScale, CAM_POS.z * distScale);
        camera.lookAt(CAM_TARGET.x, CAM_TARGET.y, CAM_TARGET.z);
        camera.updateProjectionMatrix();
        _render();
      }
    };

    const resizeObs = (typeof ResizeObserver !== 'undefined' && canvasEl.parentElement)
      ? new ResizeObserver(resize)
      : null;
    if (resizeObs) resizeObs.observe(canvasEl.parentElement);
    window.addEventListener('resize', resize);
    resize();

    const qA = new THREE.Quaternion();
    const qB = new THREE.Quaternion();
    const vA = new THREE.Vector3();
    const vB = new THREE.Vector3();

    const tick = () => {
      if (isDestroyed) return;
      rafId = requestAnimationFrame(tick);
      const now = performance.now();

      if (throwAnim) {
        const elapsed = Math.max(0, now - throwAnim.startTime);
        const elapsedSec = elapsed / 1000;

        while (
          throwAnim.nextImpactIdx < throwAnim.impacts.length &&
          throwAnim.impacts[throwAnim.nextImpactIdx].t <= elapsedSec
        ) {
          const imp = throwAnim.impacts[throwAnim.nextImpactIdx++];
          if (typeof Sound !== 'undefined' && Sound.playDiceHit) {
            Sound.playDiceHit(imp.vel, imp.surface);
          }
        }

        const frames = throwAnim.frames;
        const floatIdx = Math.min(frames.length - 1, elapsedSec * 30);
        const f0 = Math.floor(floatIdx);
        const f1 = Math.min(frames.length - 1, f0 + 1);
        const alpha = floatIdx - f0;

        const pose0 = frames[f0] || {};
        const pose1 = frames[f1] || pose0;
        for (let i = 0; i < 4; i++) {
          const p0 = pose0[i];
          const p1 = pose1[i] || p0;
          if (!p0) continue;
          vA.set(p0[0], p0[1], p0[2]);
          vB.set(p1[0], p1[1], p1[2]);
          vA.lerp(vB, alpha);
          qA.set(p0[3], p0[4], p0[5], p0[6]);
          qB.set(p1[3], p1[4], p1[5], p1[6]);
          qA.slerp(qB, alpha);
          stickGroups[i].position.copy(vA);
          stickGroups[i].quaternion.copy(qA);
        }

        if (elapsed >= throwAnim.durationMs) {
          const cb = throwAnim.onComplete;
          throwAnim.escaped.forEach((i) => { offstage[i] = true; });
          throwAnim = null;
          if (typeof cb === 'function') cb();
        }
      }

      _syncStickShadows();
      _render();
    };
    rafId = requestAnimationFrame(tick);

    function _runPhysicsSimulation(targetSticks, power, escaped) {
      const startPoses = _captureLiveStartPoses();
      const { frames, impacts } = _generatePhysicsThrow(startPoses, targetSticks, power, escaped);
      return { frames, impacts: impacts.slice(0, 20) };
    }

    function _playFrames(frames, impacts, sticks, onComplete, escaped) {
      hasThrownOnce = true;
      sticksVisible = true;
      _applySticksVisibility();
      currentSticks = [...sticks];
      const escList = Array.isArray(escaped) ? escaped.filter((v) => v >= 0 && v < 4) : [];
      throwAnim = {
        startTime: performance.now(),
        frames,
        impacts: impacts || [],
        nextImpactIdx: 0,
        durationMs: Math.max(760, (frames.length - 1) * (1000 / 30)),
        escaped: escList,
        onComplete
      };
      if (typeof Sound !== 'undefined' && Sound.playYutThrow) {
        Sound.playYutThrow();
      }
    }

    return {
      setCharging() {
        // 누르는 동안에는 윷이 모이거나 떨리지 않고 현재 놓인 자세 그대로 유지
      },

      simulateThrow(targetSticks, power, onComplete, nakSticks) {
        const sticks = (Array.isArray(targetSticks) && targetSticks.length === 4) ? targetSticks : [1, 0, 1, 0];
        const escaped = Array.isArray(nakSticks) ? nakSticks : [];
        const { frames, impacts } = _runPhysicsSimulation(sticks, power, escaped);
        _playFrames(frames, impacts, sticks, onComplete, escaped);
        return { throwFrames: frames, impactEvents: impacts };
      },

      playRemoteThrow(targetSticks, power, payload, onComplete) {
        const sticks = (Array.isArray(targetSticks) && targetSticks.length === 4) ? targetSticks : [1, 0, 1, 0];
        const escaped = (payload && Array.isArray(payload.nakSticks)) ? payload.nakSticks : [];
        if (payload && Array.isArray(payload.throwFrames) && payload.throwFrames.length > 1) {
          _playFrames(payload.throwFrames, payload.impactEvents || [], sticks, onComplete, escaped);
          return;
        }
        const { frames, impacts } = _runPhysicsSimulation(sticks, power, escaped);
        _playFrames(frames, impacts, sticks, onComplete, escaped);
      },

      syncSticks(sticks) {
        // 첫 던지기 이전 초기 대기 상태에서만 정돈 (착지한 뒤에는 이동하지 않음)
        if (throwAnim || hasThrownOnce) return;
        _layoutIdleSticks(sticks);
      },

      setSticksVisible(vis) {
        sticksVisible = Boolean(vis);
        _applySticksVisibility();
        _syncStickShadows();
        _render();
      },

      clearSticks() {
        throwAnim = null;
        sticksVisible = false;
        _applySticksVisibility();
        _syncStickShadows();
        _render();
      },

      destroy() {
        isDestroyed = true;
        throwAnim = null;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = null;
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
    rollFairYutOutcome,
    readStickFaceFromQuat,
    getRestQuatForStick,
    getNakChance,
    rollNakSticks,
    _remapThrowFrames,
    _generatePhysicsThrow,
    _simulateAttempt,
    _evalAttempt,
    _genStickParams,
    _closestPtsSegments3D,
    CONSTANTS: {
      NAK_START_POWER,
      NAK_MAX_CHANCE,
      GATHER_FRAMES: PHYS.GATHER_FRAMES,
      STAGE_ASPECT,
      ARENA_HALF_W,
      ARENA_HALF_D,
      YUT_LEN,
      YUT_R,
      YUT_CAP_HALF_SEG,
      PROB_FLAT
    }
  };
})();

if (typeof window !== 'undefined') {
  window.YutNori3D = YutNori3D;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = YutNori3D;
}
