/**
 * yutnori-3d.js - 전통 민속 윷놀이 리얼 3D 물리 윷 던지기 엔진 (v3.8.0)
 * - 암호학적 CSPRNG(crypto.getRandomValues + 기각 샘플링) 기반 난수 우선 결과 확정 후 3D 궤적 동기화
 * - Three.js r128 WebGL + Rapier3D WASM (미로드/오프라인 시 내장 3D 강체 폴백)
 * - 반원통(D형) 참나무/자작나무 윷가락 4개 (0번 빽도 전용 붉은 각인 포함) + 멍석 매트 무대
 * - 착지 시 겹침 방지 & 30fps 슬러프 보간(P2P 동일 궤적 재생 지원)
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

  // +Y_local = 둥근 등면(× × × 각인, 결과 1 / 60%), -Y_local = 평평한 배면(민무늬·0번 빽도 빨간 ×, 결과 0 / 40%)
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

  // 착지 후에도 현재 위치에서 자연스럽게 튀어올라 공중 회전 후 2단 바운스로 안착하는 넷마블 스타일 궤적 생성기
  function _generateNetmarbleThrow(startPoses, targetSticks) {
    const restItems = [];
    const minMove = 0.55;
    const quadrants = [
      { x: [-1.42, -0.34], z: [-0.80, -0.14] },
      { x: [ 0.34,  1.42], z: [-0.80, -0.14] },
      { x: [-1.42, -0.34], z: [ 0.14,  0.80] },
      { x: [ 0.34,  1.42], z: [ 0.14,  0.80] }
    ];
    for (let k = quadrants.length - 1; k > 0; k--) {
      const swap = Math.floor(_rand() * (k + 1));
      const tmp = quadrants[k];
      quadrants[k] = quadrants[swap];
      quadrants[swap] = tmp;
    }

    for (let i = 0; i < 4; i++) {
      const qBox = quadrants[i];
      let rx = _randRange(qBox.x[0], qBox.x[1]);
      let rz = _randRange(qBox.z[0], qBox.z[1]);
      const sp = startPoses[i] || { x: (i - 1.5) * 0.72, y: 0.1, z: 0, yaw: 0, roll: 0 };
      if (Math.hypot(rx - sp.x, rz - sp.z) < minMove) {
        rx = -rx * 0.84 + _randRange(-0.18, 0.18);
        rz = -rz * 0.84 + _randRange(-0.14, 0.14);
      }
      restItems.push({
        x: rx,
        z: rz,
        yaw: _randRange(-Math.PI, Math.PI)
      });
    }
    _resolveStickCapsuleLayoutXZ(restItems);

    const apexPool = [1.14, 1.30, 1.46, 1.62];
    for (let k = apexPool.length - 1; k > 0; k--) {
      const swap = Math.floor(_rand() * (k + 1));
      const tmp = apexPool[k];
      apexPool[k] = apexPool[swap];
      apexPool[swap] = tmp;
    }

    const specs = [];
    for (let i = 0; i < 4; i++) {
      const sp = startPoses[i] || { x: (i - 1.5) * 0.72, y: _getStickRestY(1), z: 0, yaw: 0, roll: 0 };
      const targetVal = targetSticks[i] === 0 ? 0 : 1;
      const targetRoll = targetVal === 0 ? Math.PI : 0;
      const restY = _getStickRestY(targetVal);

      let dYaw = restItems[i].yaw - sp.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;

      let dRollBase = targetRoll - sp.roll;
      while (dRollBase > Math.PI) dRollBase -= Math.PI * 2;
      while (dRollBase < -Math.PI) dRollBase += Math.PI * 2;
      const extraTurns = (2 + Math.floor(_rand() * 2)) * (_rand() > 0.5 ? 1 : -1);
      const totalRollDelta = dRollBase + extraTurns * Math.PI * 2;

      const stagger = i + Math.floor(_rand() * 2);
      const flightSteps = 24 + Math.floor(_rand() * 4);
      const b1Steps = 8;
      const b2Steps = 5;

      const pitchDir = _rand() > 0.5 ? 1 : -1;
      const pitchAmp = _randRange(0.40, 0.72);
      const rockDir = _rand() > 0.5 ? 1 : -1;

      const touchDrift = 0.065;
      const driftAng = _randRange(-Math.PI, Math.PI);
      const landX = Math.max(-ARENA_HALF_W + 0.90, Math.min(ARENA_HALF_W - 0.90, restItems[i].x - Math.cos(driftAng) * touchDrift));
      const landZ = Math.max(-ARENA_HALF_D + 0.76, Math.min(ARENA_HALF_D - 0.76, restItems[i].z - Math.sin(driftAng) * touchDrift));

      specs.push({
        sp,
        endX: restItems[i].x,
        endZ: restItems[i].z,
        endYaw: sp.yaw + dYaw,
        targetVal,
        targetRoll,
        restY,
        dYaw,
        totalRollDelta,
        stagger,
        flightSteps,
        b1Steps,
        b2Steps,
        apexH: apexPool[i],
        pitchDir,
        pitchAmp,
        rockDir,
        landX,
        landZ
      });
    }

    const maxTotalStep = Math.max(...specs.map(s => s.stagger + s.flightSteps + s.b1Steps + s.b2Steps)) + 2;
    const frames = [];
    const impacts = [];

    specs.forEach((s, idx) => {
      const tLand1 = Number(((s.stagger + s.flightSteps) / 60).toFixed(3));
      const tLand2 = Number(((s.stagger + s.flightSteps + s.b1Steps) / 60).toFixed(3));
      impacts.push({ t: tLand1, vel: Number((0.68 + (idx % 2) * 0.12).toFixed(2)), surface: 'felt' });
      impacts.push({ t: tLand2, vel: 0.34, surface: 'felt' });
    });
    impacts.sort((a, b) => a.t - b.t);

    for (let step = 0; step <= maxTotalStep; step++) {
      if (step % 2 !== 0 && step !== maxTotalStep) continue;
      const fp = {};
      for (let i = 0; i < 4; i++) {
        const s = specs[i];
        const localStep = step - s.stagger;
        let px, py, pz, curYaw, curPitch, curRoll;

        if (localStep <= 0) {
          px = s.sp.x;
          py = s.sp.y;
          pz = s.sp.z;
          curYaw = s.sp.yaw;
          curPitch = 0;
          curRoll = s.sp.roll;
        } else if (localStep < s.flightSteps) {
          const p = localStep / s.flightSteps;
          const xzEase = 1 - Math.pow(1 - p, 1.75);
          const spinEase = 1 - Math.pow(1 - p, 2.25);
          const smooth = p * p * (3 - 2 * p);

          px = s.sp.x + (s.landX - s.sp.x) * xzEase;
          pz = s.sp.z + (s.landZ - s.sp.z) * xzEase;
          py = s.sp.y * (1 - p) + s.restY * p + 4 * s.apexH * p * (1 - p);

          curYaw = s.sp.yaw + s.dYaw * smooth;
          curPitch = Math.sin(p * Math.PI) * s.pitchDir * s.pitchAmp;
          curRoll = s.sp.roll + s.totalRollDelta * spinEase;
        } else if (localStep < s.flightSteps + s.b1Steps) {
          const b1 = (localStep - s.flightSteps) / s.b1Steps;
          const driftEase = b1 * (2 - b1);
          px = s.landX + (s.endX - s.landX) * driftEase;
          pz = s.landZ + (s.endZ - s.landZ) * driftEase;
          py = s.restY + 4 * 0.21 * b1 * (1 - b1);
          curYaw = s.endYaw;
          curPitch = Math.sin(b1 * Math.PI) * (-s.pitchDir * 0.16);
          curRoll = s.targetRoll + Math.sin(b1 * Math.PI) * (s.rockDir * 0.24);
        } else if (localStep < s.flightSteps + s.b1Steps + s.b2Steps) {
          const b2 = (localStep - s.flightSteps - s.b1Steps) / s.b2Steps;
          px = s.endX;
          pz = s.endZ;
          py = s.restY + 4 * 0.055 * b2 * (1 - b2);
          curYaw = s.endYaw;
          curPitch = Math.sin(b2 * Math.PI) * (s.pitchDir * 0.04);
          const rockMag = s.targetVal === 0 ? 0.13 : 0.05;
          curRoll = s.targetRoll + Math.sin(b2 * Math.PI) * (-s.rockDir * rockMag);
        } else {
          px = s.endX;
          py = s.restY;
          pz = s.endZ;
          curYaw = s.endYaw;
          curPitch = 0;
          curRoll = s.targetRoll;
        }

        const qYaw = _quatFromEulerXYZ(0, curYaw, 0);
        const qLocal = _quatFromEulerXYZ(curPitch, 0, curRoll);
        const qFinal = _normalizeQuat(_quatMultiply(qYaw, qLocal));
        fp[i] = [
          Math.round(px * 1000) / 1000,
          Math.round(py * 1000) / 1000,
          Math.round(pz * 1000) / 1000,
          Math.round(qFinal.x * 1000) / 1000,
          Math.round(qFinal.y * 1000) / 1000,
          Math.round(qFinal.z * 1000) / 1000,
          Math.round(qFinal.w * 1000) / 1000
        ];
      }
      frames.push(fp);
    }

    return { frames, impacts };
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
  function _remapThrowFrames(frames, finalStates, targetSticks) {
    if (!Array.isArray(frames) || !frames.length) return;
    const identQ = { x: 0, y: 0, z: 0, w: 1 };
    const flipRollQ = { x: 0, y: 0, z: 1, w: 0 }; // 로컬 Z축 기준 180도 뒤집기
    const finalFrame = frames[frames.length - 1];

    const restItems = [];
    for (let i = 0; i < 4; i++) {
      const st = finalStates[i] || { x: (i - 1.5) * 0.85, y: _getStickRestY(targetSticks[i]), z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
      const fwd = _rotateVecByQuat([0, 0, 1], st.qx, st.qy, st.qz, st.qw);
      restItems[i] = {
        x: st.x,
        z: st.z,
        yaw: Math.atan2(fwd[0], fwd[2])
      };
    }
    _resolveStickCapsuleLayoutXZ(restItems);

    const blendStart = frames.length > 4 ? 2 : 0;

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
     D형 반원통 윷가락 180Hz 3D 강체 물리 시뮬레이터 (캡슐 충돌 · 다점 접지)
     ═══════════════════════════════════════════════════════════════ */
  const _DSTICK_CONTACT_PTS = [
    [-YUT_R * 0.85, YUT_FLAT_OFFSET, -YUT_CAP_HALF_SEG],
    [ YUT_R * 0.85, YUT_FLAT_OFFSET, -YUT_CAP_HALF_SEG],
    [-YUT_R * 0.85, YUT_FLAT_OFFSET,  YUT_CAP_HALF_SEG],
    [ YUT_R * 0.85, YUT_FLAT_OFFSET,  YUT_CAP_HALF_SEG],
    [0, YUT_R, -YUT_CAP_HALF_SEG],
    [0, YUT_R,  YUT_CAP_HALF_SEG]
  ];

  class _FallbackYutWorld {
    constructor(powerRatio = 0.5) {
      this.bodies = {};
      const p = Math.max(0, Math.min(1, powerRatio));
      const energy = 0.55 + p * 0.65;
      for (let i = 0; i < 4; i++) {
        const laneX = (i - 1.5) * 0.54 + _randRange(-0.08, 0.08);
        const startZ = 0.66 + _randRange(-0.14, 0.14);
        const yaw = _randRange(-0.45, 0.45);
        const pitch = _randRange(0.28, 0.62);
        const q = _quatMultiply(_quatFromEulerXYZ(0, yaw, 0), _quatFromEulerXYZ(pitch, 0, _randRange(-0.35, 0.35)));
        this.bodies[i] = {
          x: laneX,
          y: 0.44 + _rand() * 0.16,
          z: startZ,
          qx: q.x, qy: q.y, qz: q.z, qw: q.w,
          vx: (i - 1.5) * 0.65 * energy + _randRange(-1.1, 1.1) * energy,
          vy: (4.4 + _randRange(0.3, 1.3)) * (0.82 + p * 0.25),
          vz: (-1.75 - _randRange(0.2, 1.1)) * (0.82 + p * 0.28),
          wx: _randRange(-11, 11) * energy,
          wy: _randRange(-6.5, 6.5) * energy,
          wz: (_rand() > 0.5 ? 1 : -1) * _randRange(12, 20) * energy
        };
      }
    }

    step(dt = 1 / 60) {
      const hits = [];
      const subSteps = 3;
      const subDt = dt / subSteps;
      const maxTipX = ARENA_HALF_W - YUT_R - 0.14;
      const maxTipZ = ARENA_HALF_D - YUT_R - 0.10;
      const minCapDist = YUT_R * 2 + 0.06;
      const invI_xz = 3.2;
      const invI_y = 5.4;

      for (let sub = 0; sub < subSteps; sub++) {
        for (let i = 0; i < 4; i++) {
          const b = this.bodies[i];
          b.vy -= 25.0 * subDt;
          b.x += b.vx * subDt;
          b.y += b.vy * subDt;
          b.z += b.vz * subDt;

          const wLen = Math.hypot(b.wx, b.wy, b.wz);
          if (wLen > 1e-4) {
            const ang = wLen * subDt * 0.5;
            const s = Math.sin(ang) / wLen;
            const dq = { x: b.wx * s, y: b.wy * s, z: b.wz * s, w: Math.cos(ang) };
            const nq = _normalizeQuat(_quatMultiply(dq, { x: b.qx, y: b.qy, z: b.qz, w: b.qw }));
            b.qx = nq.x; b.qy = nq.y; b.qz = nq.z; b.qw = nq.w;
          }

          // D형 6개 모서리/등선 접점 기반 바닥 반발·회전 토크·마찰
          let deepestPen = 0;
          let contactCount = 0;
          for (let c = 0; c < _DSTICK_CONTACT_PTS.length; c++) {
            const rWorld = _rotateVecByQuat(_DSTICK_CONTACT_PTS[c], b.qx, b.qy, b.qz, b.qw);
            const wy = b.y + rWorld[1];
            if (wy < 0) {
              contactCount++;
              if (-wy > deepestPen) deepestPen = -wy;

              // v_pt = v + omega x r
              const vpx = b.vx + (b.wy * rWorld[2] - b.wz * rWorld[1]);
              const vpy = b.vy + (b.wz * rWorld[0] - b.wx * rWorld[2]);
              const vpz = b.vz + (b.wx * rWorld[1] - b.wy * rWorld[0]);

              if (vpy < 0) {
                const restit = vpy < -1.1 ? 0.30 : 0.0;
                const rCrossNx = -rWorld[2];
                const rCrossNz = rWorld[0];
                const kNorm = 0.5 + (rCrossNx * rCrossNx + rCrossNz * rCrossNz) * invI_xz;
                const jn = -(1 + restit) * vpy / Math.max(0.5, kNorm);

                b.vy += jn * 0.52;
                b.wx += (rWorld[2] * jn) * invI_xz * 0.45;
                b.wz += (-rWorld[0] * jn) * invI_xz * 0.45;

                // 바닥 수평 마찰 임펄스
                const fricScale = 0.36;
                const jtx = -vpx * fricScale;
                const jtz = -vpz * fricScale;
                b.vx += jtx * 0.5;
                b.vz += jtz * 0.5;
                b.wx += (-rWorld[1] * jtz) * invI_xz * 0.32;
                b.wy += (rWorld[2] * jtx - rWorld[0] * jtz) * invI_y * 0.25;
                b.wz += (rWorld[1] * jtx) * invI_xz * 0.32;

                if (-vpy > 1.8 && sub === 0) {
                  hits.push({ vel: Math.min(1, -vpy / 11), surface: 'felt' });
                }
              }
            }
          }

          if (deepestPen > 0) {
            b.y += deepestPen * 0.92;
            const drag = contactCount >= 2 ? 0.94 : 0.985;
            b.vx *= drag;
            b.vz *= drag;
            b.wx *= drag;
            b.wy *= drag;
            b.wz *= drag;
          }

          // 양 끝단 기준 무대 벽면 반발 (끝부분이 화면 밖으로 절대 나가지 않음)
          const fwd = _rotateVecByQuat([0, 0, 1], b.qx, b.qy, b.qz, b.qw);
          const hx = fwd[0] * YUT_CAP_HALF_SEG;
          const hz = fwd[2] * YUT_CAP_HALF_SEG;
          const pMinX = Math.min(b.x - hx, b.x + hx);
          const pMaxX = Math.max(b.x - hx, b.x + hx);
          const pMinZ = Math.min(b.z - hz, b.z + hz);
          const pMaxZ = Math.max(b.z - hz, b.z + hz);

          if (pMaxX > maxTipX) { b.x -= (pMaxX - maxTipX); if (b.vx > 0) b.vx = -b.vx * 0.42; }
          else if (pMinX < -maxTipX) { b.x += (-maxTipX - pMinX); if (b.vx < 0) b.vx = -b.vx * 0.42; }
          if (pMaxZ > maxTipZ) { b.z -= (pMaxZ - maxTipZ); if (b.vz > 0) b.vz = -b.vz * 0.42; }
          else if (pMinZ < -maxTipZ) { b.z += (-maxTipZ - pMinZ); if (b.vz < 0) b.vz = -b.vz * 0.42; }
        }

        // 3D 캡슐 선분-선분 충돌 해결 (윷가락끼리 교차/통과/겹침 원천 차단)
        for (let i = 0; i < 4; i++) {
          for (let j = i + 1; j < 4; j++) {
            const A = this.bodies[i];
            const B = this.bodies[j];
            const fA = _rotateVecByQuat([0, 0, 1], A.qx, A.qy, A.qz, A.qw);
            const fB = _rotateVecByQuat([0, 0, 1], B.qx, B.qy, B.qz, B.qw);
            const a0 = [A.x - fA[0] * YUT_CAP_HALF_SEG, A.y - fA[1] * YUT_CAP_HALF_SEG, A.z - fA[2] * YUT_CAP_HALF_SEG];
            const a1 = [A.x + fA[0] * YUT_CAP_HALF_SEG, A.y + fA[1] * YUT_CAP_HALF_SEG, A.z + fA[2] * YUT_CAP_HALF_SEG];
            const b0 = [B.x - fB[0] * YUT_CAP_HALF_SEG, B.y - fB[1] * YUT_CAP_HALF_SEG, B.z - fB[2] * YUT_CAP_HALF_SEG];
            const b1 = [B.x + fB[0] * YUT_CAP_HALF_SEG, B.y + fB[1] * YUT_CAP_HALF_SEG, B.z + fB[2] * YUT_CAP_HALF_SEG];

            const res = _closestPtsSegments3D(a0, a1, b0, b1);
            if (res.dist < minCapDist) {
              const nx = res.dist > 1e-4 ? res.dx / res.dist : 1;
              const ny = res.dist > 1e-4 ? res.dy / res.dist : 0;
              const nz = res.dist > 1e-4 ? res.dz / res.dist : 0;
              const ov = (minCapDist - res.dist) * 0.54;
              A.x -= nx * ov; A.y = Math.max(0.03, A.y - ny * ov); A.z -= nz * ov;
              B.x += nx * ov; B.y = Math.max(0.03, B.y + ny * ov); B.z += nz * ov;

              const rAx = res.c1[0] - A.x, rAy = res.c1[1] - A.y, rAz = res.c1[2] - A.z;
              const rBx = res.c2[0] - B.x, rBy = res.c2[1] - B.y, rBz = res.c2[2] - B.z;
              const vAx = A.vx + (A.wy * rAz - A.wz * rAy), vAy = A.vy + (A.wz * rAx - A.wx * rAz), vAz = A.vz + (A.wx * rAy - A.wy * rAx);
              const vBx = B.vx + (B.wy * rBz - B.wz * rBy), vBy = B.vy + (B.wz * rBx - B.wx * rBz), vBz = B.vz + (B.wx * rBy - B.wy * rBx);
              const vn = (vBx - vAx) * nx + (vBy - vAy) * ny + (vBz - vAz) * nz;

              if (vn < 0) {
                const jImp = -1.36 * vn * 0.45;
                A.vx -= jImp * nx; A.vy -= jImp * ny; A.vz -= jImp * nz;
                B.vx += jImp * nx; B.vy += jImp * ny; B.vz += jImp * nz;

                A.wx -= (rAy * nz - rAz * ny) * jImp * invI_xz * 0.45;
                A.wy -= (rAz * nx - rAx * nz) * jImp * invI_y * 0.45;
                A.wz -= (rAx * ny - rAy * nx) * jImp * invI_xz * 0.45;
                B.wx += (rBy * nz - rBz * ny) * jImp * invI_xz * 0.45;
                B.wy += (rBz * nx - rBx * nz) * jImp * invI_y * 0.45;
                B.wz += (rBx * ny - rBy * nx) * jImp * invI_xz * 0.45;

                if (-vn > 1.4 && sub === 0) hits.push({ vel: Math.min(1, -vn / 9), surface: 'wood' });
              }
            }
          }
        }
      }
      return hits;
    }

    getState(idx) {
      const b = this.bodies[idx];
      return b ? { ...b } : null;
    }

    isAllSleeping() {
      for (let i = 0; i < 4; i++) {
        const b = this.bodies[i];
        const lin = Math.hypot(b.vx, b.vy, b.vz);
        const ang = Math.hypot(b.wx, b.wy, b.wz);
        if (b.y > YUT_R + 0.08 || lin > 0.22 || ang > 0.42) return false;
      }
      return true;
    }

    free() {}
  }

  function _createThrowSimWorld(powerRatio) {
    return new _FallbackYutWorld(powerRatio);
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

    // 평평한 배면 (1~3번: 민무늬 원목, 0번 빽도: 한쪽 끝 빨간 × 표시)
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
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#c81e1e';
      ctx.lineWidth = 8.5;
      const cx = 80, cy = 96, r = 16;
      ctx.beginPath();
      ctx.moveTo(cx - r, cy - r);
      ctx.lineTo(cx + r, cy + r);
      ctx.moveTo(cx + r, cy - r);
      ctx.lineTo(cx - r, cy + r);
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
    if (THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;
    if (THREE.ACESFilmicToneMapping) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.94;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#b68d4a').convertSRGBToLinear();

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
    scene.add(matMesh);
    disposables.push(matTex, matBump, matGeo, matMaterial);

    // 2. 4개 3D D형 원목 윷가락 (둥근 등면=× × ×, 평평한 배면=민무늬·0번 빽도는 빨간 ×)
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
    let hasThrownOnce = false;
    let throwAnim = null;
    let rafId = null;
    let isDestroyed = false;
    let lastW = 0;
    let lastH = 0;

    function _syncStickShadows() {
      for (let i = 0; i < 4; i++) {
        const grp = stickGroups[i];
        const sh = stickShadows[i];
        if (!grp || !sh) continue;
        const f = _rotateVecByQuat([0, 0, 1], grp.quaternion.x, grp.quaternion.y, grp.quaternion.z, grp.quaternion.w);
        const yaw = Math.atan2(f[0], f[2]);
        const lift = Math.max(0, grp.position.y - YUT_R);
        const fade = Math.max(0.10, 1 - lift * 0.48);
        sh.mesh.position.set(grp.position.x - 0.07 - lift * 0.10, 0.008, grp.position.z + 0.06 + lift * 0.06);
        sh.mesh.rotation.set(-Math.PI / 2, 0, yaw);
        sh.mesh.scale.set(1 + lift * 0.22, 1 + lift * 0.14, 1);
        sh.mat.opacity = 0.42 * fade;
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
        const f = _rotateVecByQuat([0, 0, 1], q.x, q.y, q.z, q.w);
        const yaw = Math.atan2(f[0], f[2]);
        const val = readStickFaceFromQuat(q.x, q.y, q.z, q.w);
        poses.push({
          x: grp.position.x,
          y: grp.position.y,
          z: grp.position.z,
          yaw,
          roll: val === 0 ? Math.PI : 0
        });
      }
      return poses;
    }

    _layoutIdleSticks(currentSticks);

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
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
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
          throwAnim = null;
          if (typeof cb === 'function') cb();
        }
      }

      _syncStickShadows();
      _render();
    };
    rafId = requestAnimationFrame(tick);

    function _runPhysicsSimulation(targetSticks) {
      const startPoses = _captureLiveStartPoses();
      const { frames, impacts } = _generateNetmarbleThrow(startPoses, targetSticks);
      return { frames, impacts: impacts.slice(0, 20) };
    }

    function _playFrames(frames, impacts, sticks, onComplete) {
      hasThrownOnce = true;
      currentSticks = [...sticks];
      throwAnim = {
        startTime: performance.now(),
        frames,
        impacts: impacts || [],
        nextImpactIdx: 0,
        durationMs: Math.max(760, (frames.length - 1) * (1000 / 30)),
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

      simulateThrow(targetSticks, power, onComplete) {
        const sticks = (Array.isArray(targetSticks) && targetSticks.length === 4) ? targetSticks : [1, 0, 1, 0];
        const { frames, impacts } = _runPhysicsSimulation(sticks);
        _playFrames(frames, impacts, sticks, onComplete);
        return { throwFrames: frames, impactEvents: impacts };
      },

      playRemoteThrow(targetSticks, power, payload, onComplete) {
        const sticks = (Array.isArray(targetSticks) && targetSticks.length === 4) ? targetSticks : [1, 0, 1, 0];
        if (payload && Array.isArray(payload.throwFrames) && payload.throwFrames.length > 1) {
          _playFrames(payload.throwFrames, payload.impactEvents || [], sticks, onComplete);
          return;
        }
        const { frames, impacts } = _runPhysicsSimulation(sticks);
        _playFrames(frames, impacts, sticks, onComplete);
      },

      syncSticks(sticks) {
        // 첫 던지기 이전 초기 대기 상태에서만 정돈 (착지한 뒤에는 이동하지 않음)
        if (throwAnim || hasThrownOnce) return;
        _layoutIdleSticks(sticks);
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
    _remapThrowFrames,
    _generateNetmarbleThrow,
    _closestPtsSegments3D,
    _FallbackYutWorld,
    CONSTANTS: {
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
