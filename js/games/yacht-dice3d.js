/**
 * yacht-dice3d.js - 요트 다이스 리얼 3D 물리 엔진 & 바구니 연출 렌더러
 * - Three.js (r128) WebGL + Rapier3D WASM(@dimforge/rapier3d-compat) 기반 (미로드/오프라인 시 3D 강체 폴백)
 * - 4단계 물리 시퀀스: 바구니 대기 -> 드래그 쉐이킹 -> 드래그 해제 시 바구니 이탈 및 바닥 쏟아짐 -> 정지 후 정렬된 상태로 카메라 근접 쇼케이스
 */
const YachtDice3D = (() => {
  'use strict';

  const TRAY_W = 7.2;
  const TRAY_D = 5.0;
  const TRAY_HALF_W = TRAY_W / 2;
  const TRAY_HALF_D = TRAY_D / 2;
  const DIE_SIZE = 1.02;
  const DIE_HALF = DIE_SIZE / 2;
  const DIE_CORNER_R = 0.095;

  const CAM_POS = { x: 0, y: 9.35, z: 5.85 };
  const CAM_TARGET = { x: 0, y: 0.15, z: 0.15 };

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
     순수 수학 유틸 (테스트 및 물리-렌더 공용)
     ═══════════════════════════════════════════════════════════════ */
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

  function getShowcaseQuatForFace(faceVal, camPos = CAM_POS, diePos = { x: 0, y: 3.5, z: 2.8 }) {
    const spec = FACE_SPECS.find(s => s.val === faceVal) || FACE_SPECS[2];
    const lz = spec.normal;
    const ly = spec.up;
    const lx = _normalizeVec3(_crossVec3(ly, lz));

    const toCam = _normalizeVec3([
      camPos.x - diePos.x,
      camPos.y - diePos.y,
      camPos.z - diePos.z
    ]);
    const worldUp = [0, 1, 0];
    const upProjRaw = [
      worldUp[0] - toCam[0] * _dotVec3(worldUp, toCam),
      worldUp[1] - toCam[1] * _dotVec3(worldUp, toCam),
      worldUp[2] - toCam[2] * _dotVec3(worldUp, toCam)
    ];
    const wy = _normalizeVec3(
      Math.hypot(upProjRaw[0], upProjRaw[1], upProjRaw[2]) > 1e-4 ? upProjRaw : [0, 0, -1]
    );
    const wx = _normalizeVec3(_crossVec3(wy, toCam));
    const wz = toCam;

    // R = W * L^T (columns of W multiplied by rows of L^T = columns of L)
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

  /* ═══════════════════════════════════════════════════════════════
     순수 JS 3D 강체 물리 폴백 (Rapier3D 미로드·오프라인·테스트 환경용)
     ═══════════════════════════════════════════════════════════════ */
  class _FallbackPhysicsWorld {
    constructor(diceIndices, initStates) {
      this.bodies = {};
      this.cup = { x: 0, y: 2.15, z: 0.1, vx: 0, vz: 0, active: true };
      diceIndices.forEach((idx, rank) => {
        const st = initStates && initStates[idx];
        const col = rank % 3 - 1;
        const row = Math.floor(rank / 3) - 0.5;
        this.bodies[idx] = {
          x: st ? st.x : col * 0.85,
          y: st ? st.y : 2.1 + rank * 0.18,
          z: st ? st.z : row * 0.85 + 0.1,
          qx: st ? st.qx : 0,
          qy: st ? st.qy : 0,
          qz: st ? st.qz : 0,
          qw: st ? st.qw : 1,
          vx: st ? st.vx : (Math.random() - 0.5) * 2.0,
          vy: st ? st.vy : 0,
          vz: st ? st.vz : (Math.random() - 0.5) * 2.0,
          wx: st ? st.wx : (Math.random() - 0.5) * 8,
          wy: st ? st.wy : (Math.random() - 0.5) * 8,
          wz: st ? st.wz : (Math.random() - 0.5) * 8
        };
      });
    }

    setCup(x, y, z, vx, vz, active) {
      this.cup.x = x;
      this.cup.y = y;
      this.cup.z = z;
      this.cup.vx = vx || 0;
      this.cup.vz = vz || 0;
      this.cup.active = active !== false;
    }

    step(dt = 1 / 60) {
      const hits = [];
      const keys = Object.keys(this.bodies);
      const half = DIE_HALF;
      const cupFloorY = this.cup.y - 0.62;
      const cupCeilY = this.cup.y + 1.05;
      const cupR = 1.02;

      for (let k = 0; k < keys.length; k++) {
        const b = this.bodies[keys[k]];
        b.vy -= 28.0 * dt;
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
          // 바구니 바닥 & 뚜껑 & 원형 내벽 충돌
          if (b.y - half < cupFloorY) {
            const imp = Math.abs(b.vy);
            b.y = cupFloorY + half;
            b.vy = Math.abs(b.vy) * 0.42 + Math.hypot(this.cup.vx, this.cup.vz) * 0.14;
            b.vx += this.cup.vx * 0.25 + (Math.random() - 0.5) * 1.4;
            b.vz += this.cup.vz * 0.25 + (Math.random() - 0.5) * 1.4;
            b.wx += (Math.random() - 0.5) * 5;
            b.wy += (Math.random() - 0.5) * 5;
            b.wz += (Math.random() - 0.5) * 5;
            if (imp > 1.8) hits.push({ vel: Math.min(1, imp / 10), surface: 'wood' });
          } else if (b.y + half > cupCeilY) {
            b.y = cupCeilY - half;
            b.vy = -Math.abs(b.vy) * 0.35;
          }
          const dx = b.x - this.cup.x;
          const dz = b.z - this.cup.z;
          const dist = Math.hypot(dx, dz);
          if (dist > cupR && dist > 1e-4) {
            const nx = dx / dist, nz = dz / dist;
            b.x = this.cup.x + nx * cupR;
            b.z = this.cup.z + nz * cupR;
            const vn = (b.vx - this.cup.vx) * nx + (b.vz - this.cup.vz) * nz;
            if (vn > 0) {
              b.vx -= 1.5 * vn * nx;
              b.vz -= 1.5 * vn * nz;
              b.wx += nz * vn * 1.6;
              b.wz -= nx * vn * 1.6;
              if (vn > 1.4) hits.push({ vel: Math.min(1, vn / 9), surface: 'wood' });
            }
          }
        } else {
          // 트레이 펠트 바닥 충돌 + 자연스러운 바닥 안착 토크
          if (b.y - half < 0) {
            const impactSpd = Math.abs(b.vy);
            b.y = half;
            b.vy = impactSpd > 0.9 ? impactSpd * 0.42 : 0;
            b.vx *= 0.78;
            b.vz *= 0.78;
            b.wx = b.vz * 1.15 + b.wx * 0.72;
            b.wz = -b.vx * 1.15 + b.wz * 0.72;
            b.wy *= 0.75;
            if (impactSpd > 1.3) hits.push({ vel: Math.min(1, impactSpd / 12), surface: 'felt' });
          }
          // 구르기 정면 토크 (정육면체 모서리 기울어짐 해소)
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
            b.vx *= 0.945;
            b.vz *= 0.945;
            b.wx *= 0.88;
            b.wy *= 0.86;
            b.wz *= 0.88;
          }

          // 트레이 4면 원목 벽 반발
          const limX = TRAY_HALF_W - half - 0.08;
          const limZ = TRAY_HALF_D - half - 0.08;
          if (b.x > limX) {
            const s = Math.abs(b.vx);
            b.x = limX;
            b.vx = -Math.abs(b.vx) * 0.52;
            b.wz += s * 0.9;
            if (s > 1.2) hits.push({ vel: Math.min(1, s / 10), surface: 'wood' });
          } else if (b.x < -limX) {
            const s = Math.abs(b.vx);
            b.x = -limX;
            b.vx = Math.abs(b.vx) * 0.52;
            b.wz -= s * 0.9;
            if (s > 1.2) hits.push({ vel: Math.min(1, s / 10), surface: 'wood' });
          }
          if (b.z > limZ) {
            const s = Math.abs(b.vz);
            b.z = limZ;
            b.vz = -Math.abs(b.vz) * 0.52;
            b.wx -= s * 0.9;
            if (s > 1.2) hits.push({ vel: Math.min(1, s / 10), surface: 'wood' });
          } else if (b.z < -limZ) {
            const s = Math.abs(b.vz);
            b.z = -limZ;
            b.vz = Math.abs(b.vz) * 0.52;
            b.wx += s * 0.9;
            if (s > 1.2) hits.push({ vel: Math.min(1, s / 10), surface: 'wood' });
          }
        }
      }

      // 주사위 간 3D 구체/박스 탄성 충돌
      const minDist = DIE_SIZE * 1.08;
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
              const jImp = -(1.42) * vn * 0.5;
              a.vx -= jImp * nx; a.vy -= jImp * ny; a.vz -= jImp * nz;
              b.vx += jImp * nx; b.vy += jImp * ny; b.vz += jImp * nz;
              a.wx += (Math.random() - 0.5) * 4;
              b.wz += (Math.random() - 0.5) * 4;
              if (-vn > 1.5) hits.push({ vel: Math.min(1, -vn / 10), surface: 'dice' });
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
      const keys = Object.keys(this.bodies);
      for (let k = 0; k < keys.length; k++) {
        const b = this.bodies[keys[k]];
        const lin = Math.hypot(b.vx, b.vy, b.vz);
        const ang = Math.hypot(b.wx, b.wy, b.wz);
        if (b.y > DIE_HALF + 0.08 || lin > 0.14 || ang > 0.25) return false;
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
          b.wx += (Math.random() - 0.5) * 9;
          b.wz += (Math.random() - 0.5) * 9;
        }
      });
    }
  }

  /* ═══════════════════════════════════════════════════════════════
     Three.js  procedural 텍스처 & 라운드 주사위 / 바구니 지오메트리
     ═══════════════════════════════════════════════════════════════ */
  function _createFaceTexture(THREE, val) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    // 따뜻한 아이보리 레진 베이스
    const bgGrad = ctx.createRadialGradient(128, 128, 30, 128, 128, 165);
    bgGrad.addColorStop(0, '#ffffff');
    bgGrad.addColorStop(0.75, '#f8f5ec');
    bgGrad.addColorStop(1, '#e8e2d3');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 256, 256);

    // 은은한 모서리 테두리 깊이감
    ctx.strokeStyle = 'rgba(17, 24, 39, 0.12)';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 248, 248);

    const drawPip = (cx, cy, r, color) => {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy + 2, r + 1.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx - r * 0.28, cy - r * 0.28, Math.max(2, r * 0.22), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.fill();
      ctx.restore();
    };

    const p = [68, 128, 188];
    const r = 21;
    const ink = '#111827';
    if (val === 1) {
      drawPip(128, 128, 34, '#dc2626');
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

  function _createFeltTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#18362e';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3600; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect(x, y, 2, 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 2);
    return tex;
  }

  function _createBasketTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#6c3515';
    ctx.fillRect(0, 0, 256, 128);
    // 따뜻한 우븐 라탄 + 가죽 스티치 질감
    for (let y = 0; y < 128; y += 16) {
      ctx.fillStyle = y % 32 === 0 ? '#7d401b' : '#58290f';
      ctx.fillRect(0, y, 256, 13);
      for (let x = (y % 32 === 0 ? 0 : 12); x < 256; x += 24) {
        ctx.fillStyle = '#8b4a22';
        ctx.fillRect(x, y + 2, 18, 9);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(x + 18, y + 2, 6, 9);
      }
    }
    ctx.fillStyle = 'rgba(255,230,190,0.16)';
    ctx.fillRect(0, 0, 256, 8);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(3, 1);
    return tex;
  }

  function _createRoundedDiceGeometry(THREE) {
    const geo = new THREE.BoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE, 6, 6, 6);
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
  function _createSimWorld(diceIndices, initStates) {
    const R = (typeof window !== 'undefined') ? window.RAPIER : null;
    if (R && typeof R.World === 'function') {
      try {
        const world = new R.World({ x: 0, y: -28.0, z: 0 });
        const floorBody = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0, -0.4, 0));
        world.createCollider(R.ColliderDesc.cuboid(TRAY_HALF_W + 1.5, 0.4, TRAY_HALF_D + 1.5).setFriction(0.72).setRestitution(0.36), floorBody);

        // 트레이 외곽 4벽
        const wallH = 2.6;
        const wallT = 0.45;
        const addWall = (tx, ty, tz, hx, hy, hz) => {
          const b = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(tx, ty, tz));
          world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setFriction(0.3).setRestitution(0.52), b);
        };
        addWall(TRAY_HALF_W + wallT, wallH * 0.5, 0, wallT, wallH * 0.5, TRAY_HALF_D + 0.5);
        addWall(-TRAY_HALF_W - wallT, wallH * 0.5, 0, wallT, wallH * 0.5, TRAY_HALF_D + 0.5);
        addWall(0, wallH * 0.5, TRAY_HALF_D + wallT, TRAY_HALF_W + 0.5, wallH * 0.5, wallT);
        addWall(0, wallH * 0.5, -TRAY_HALF_D - wallT, TRAY_HALF_W + 0.5, wallH * 0.5, wallT);

        // 바구니 Kinematic 강체 (바닥 + 8각 내벽 + 흔들 때 임시 상단 캡)
        const cupBody = world.createRigidBody(
          R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 2.15, 0.1)
        );
        const cupColliders = [];
        const addCupCol = (desc) => {
          const col = world.createCollider(desc, cupBody);
          cupColliders.push(col);
          return col;
        };
        addCupCol(R.ColliderDesc.cuboid(1.25, 0.16, 1.25).setTranslation(0, -0.78, 0).setRestitution(0.45).setFriction(0.35));
        const ceilCol = addCupCol(R.ColliderDesc.cuboid(1.45, 0.16, 1.45).setTranslation(0, 1.18, 0).setRestitution(0.38));
        const segs = 8;
        const ringR = 1.42;
        for (let s = 0; s < segs; s++) {
          const ang = (s / segs) * Math.PI * 2;
          const wx = Math.cos(ang) * ringR;
          const wz = Math.sin(ang) * ringR;
          const q = _quatFromEulerXYZ(0, -ang, 0);
          addCupCol(
            R.ColliderDesc.cuboid(0.18, 1.02, 0.68)
              .setTranslation(wx, 0.22, wz)
              .setRotation(q)
              .setRestitution(0.48)
              .setFriction(0.25)
          );
        }

        const dieBodies = {};
        const lastVel = {};
        diceIndices.forEach((idx, rank) => {
          const st = initStates && initStates[idx];
          const col = rank % 3 - 1;
          const row = Math.floor(rank / 3) - 0.5;
          const bd = R.RigidBodyDesc.dynamic()
            .setTranslation(st ? st.x : col * 0.72, st ? st.y : 2.0 + rank * 0.15, st ? st.z : row * 0.72 + 0.1)
            .setLinearDamping(0.38)
            .setAngularDamping(0.48)
            .setCcdEnabled(true);
          if (st) bd.setRotation({ x: st.qx, y: st.qy, z: st.qz, w: st.qw });
          const body = world.createRigidBody(bd);
          if (st) {
            body.setLinvel({ x: st.vx || 0, y: st.vy || 0, z: st.vz || 0 }, true);
            body.setAngvel({ x: st.wx || 0, y: st.wy || 0, z: st.wz || 0 }, true);
          }
          world.createCollider(
            R.ColliderDesc.cuboid(DIE_HALF, DIE_HALF, DIE_HALF).setFriction(0.48).setRestitution(0.44).setDensity(1.3),
            body
          );
          dieBodies[idx] = body;
          lastVel[idx] = { x: 0, y: 0, z: 0 };
        });

        let cupActive = true;
        return {
          isRapier: true,
          setCup(x, y, z, vx, vz, active, rotQ) {
            if (active === false && cupActive) {
              cupActive = false;
              cupColliders.forEach(c => c.setSensor(true));
              cupBody.setNextKinematicTranslation({ x: -12, y: 12, z: -12 });
              return;
            }
            if (active !== false && !cupActive) {
              cupActive = true;
              cupColliders.forEach(c => c.setSensor(false));
            }
            if (cupActive) {
              if (ceilCol) ceilCol.setSensor(false);
              cupBody.setNextKinematicTranslation({ x, y, z });
              if (rotQ) cupBody.setNextKinematicRotation(rotQ);
            }
          },
          applyPourImpulse(throwVx, throwVz) {
            const keys = Object.keys(dieBodies);
            keys.forEach((k, rank) => {
              const b = dieBodies[k];
              const spread = (rank - (keys.length - 1) / 2) * 1.45;
              const lv = b.linvel();
              b.setLinvel({
                x: (lv.x * 0.45) + throwVx * 0.95 + spread + (Math.random() - 0.5) * 1.8,
                y: Math.min(-1.8, lv.y - 2.6 - Math.random() * 1.4),
                z: (lv.z * 0.45) + throwVz * 0.95 + 1.2 + (Math.random() - 0.5) * 2.2
              }, true);
              b.setAngvel({
                x: (Math.random() - 0.5) * 20 + 6,
                y: (Math.random() - 0.5) * 16,
                z: (Math.random() - 0.5) * 20 - spread * 2.2
              }, true);
            });
          },
          step() {
            world.step();
            const hits = [];
            const keys = Object.keys(dieBodies);
            for (let i = 0; i < keys.length; i++) {
              const k = keys[i];
              const b = dieBodies[k];
              const t = b.translation();
              const v = b.linvel();
              const pv = lastVel[k];
              const dv = Math.hypot(v.x - pv.x, v.y - pv.y, v.z - pv.z);
              if (dv > 2.4) {
                const nearWall = Math.abs(t.x) > TRAY_HALF_W - 0.95 || Math.abs(t.z) > TRAY_HALF_D - 0.95;
                const surf = cupActive ? 'wood' : (nearWall ? 'wood' : (t.y <= DIE_HALF + 0.16 ? 'felt' : 'dice'));
                hits.push({ vel: Math.min(1, dv / 14), surface: surf });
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
              if (t.y > DIE_HALF + 0.08 || lin > 0.22 || ang > 0.32) return false;
            }
            return true;
          },
          nudgeCockedDice() {
            Object.keys(dieBodies).forEach((k) => {
              const b = dieBodies[k];
              const r = b.rotation();
              const { dot } = readTopFaceFromQuat(r.x, r.y, r.z, r.w);
              if (dot < 0.96) {
                b.setLinvel({ x: (Math.random() - 0.5) * 2, y: 2.8, z: (Math.random() - 0.5) * 2 }, true);
                b.setAngvel({ x: (Math.random() - 0.5) * 10, y: 0, z: (Math.random() - 0.5) * 10 }, true);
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
    return {
      isRapier: false,
      setCup(x, y, z, vx, vz, active) { fb.setCup(x, y, z, vx, vz, active); },
      applyPourImpulse(throwVx, throwVz) {
        const keys = Object.keys(fb.bodies);
        keys.forEach((k, rank) => {
          const b = fb.bodies[k];
          const spread = (rank - (keys.length - 1) / 2) * 1.45;
          b.vx = b.vx * 0.4 + throwVx * 0.9 + spread + (Math.random() - 0.5) * 1.8;
          b.vy = Math.min(-1.8, b.vy - 2.6 - Math.random() * 1.2);
          b.vz = b.vz * 0.4 + throwVz * 0.9 + 1.1 + (Math.random() - 0.5) * 2.0;
          b.wx += (Math.random() - 0.5) * 18 + 6;
          b.wy += (Math.random() - 0.5) * 14;
          b.wz += (Math.random() - 0.5) * 18 - spread * 2.0;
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
     메인 3D 무대 컨트롤러 (createInstance)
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

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#132923');

    const camera = new THREE.PerspectiveCamera(38, 1.4, 0.1, 60);
    camera.position.set(CAM_POS.x, CAM_POS.y, CAM_POS.z);
    camera.lookAt(CAM_TARGET.x, CAM_TARGET.y, CAM_TARGET.z);

    // 조명 세팅
    scene.add(new THREE.AmbientLight('#f8fafc', 0.65));
    scene.add(new THREE.HemisphereLight('#fffbeb', '#1e293b', 0.42));

    const dirLight = new THREE.DirectionalLight('#fffdf8', 0.92);
    dirLight.position.set(3.2, 12.5, 4.5);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 26;
    dirLight.shadow.camera.left = -5.5;
    dirLight.shadow.camera.right = 5.5;
    dirLight.shadow.camera.top = 5.0;
    dirLight.shadow.camera.bottom = -5.0;
    dirLight.shadow.bias = -0.0008;
    scene.add(dirLight);

    const rimLight = new THREE.DirectionalLight('#bae6fd', 0.25);
    rimLight.position.set(-4.5, 5.5, -5.0);
    scene.add(rimLight);

    // 1. 펠트 바닥 & 원목 테두리 트레이
    const disposables = [];
    const feltTex = _createFeltTexture(THREE);
    disposables.push(feltTex);
    const feltGeo = new THREE.PlaneGeometry(TRAY_W + 0.4, TRAY_D + 0.4);
    const feltMat = new THREE.MeshStandardMaterial({ map: feltTex, roughness: 0.92, metalness: 0.0 });
    const feltMesh = new THREE.Mesh(feltGeo, feltMat);
    feltMesh.rotation.x = -Math.PI / 2;
    feltMesh.receiveShadow = true;
    scene.add(feltMesh);
    disposables.push(feltGeo, feltMat);

    const woodMat = new THREE.MeshStandardMaterial({ color: '#5c2a0e', roughness: 0.55, metalness: 0.05 });
    disposables.push(woodMat);
    const addRimMesh = (w, h, d, px, py, pz) => {
      const g = new THREE.BoxGeometry(w, h, d);
      const m = new THREE.Mesh(g, woodMat);
      m.position.set(px, py, pz);
      m.castShadow = true;
      m.receiveShadow = true;
      scene.add(m);
      disposables.push(g);
    };
    const rimH = 1.05;
    const rimT = 0.6;
    addRimMesh(TRAY_W + rimT * 2, rimH, rimT, 0, rimH * 0.45, -TRAY_HALF_D - rimT * 0.5);
    addRimMesh(TRAY_W + rimT * 2, rimH, rimT, 0, rimH * 0.45, TRAY_HALF_D + rimT * 0.5);
    addRimMesh(rimT, rimH, TRAY_D + 0.2, -TRAY_HALF_W - rimT * 0.5, rimH * 0.45, 0);
    addRimMesh(rimT, rimH, TRAY_D + 0.2, TRAY_HALF_W + rimT * 0.5, rimH * 0.45, 0);

    // 2. 5개 라운드 주사위 메시
    const dieGeo = _createRoundedDiceGeometry(THREE);
    disposables.push(dieGeo);
    const faceOrderForMaterials = [3, 4, 1, 6, 2, 5]; // +X,-X,+Y,-Y,+Z,-Z
    const diceMats = faceOrderForMaterials.map(v => {
      const tex = _createFaceTexture(THREE, v);
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.22, metalness: 0.04 });
      disposables.push(tex, mat);
      return mat;
    });

    const diceMeshes = [];
    for (let i = 0; i < 5; i++) {
      const mesh = new THREE.Mesh(dieGeo, diceMats);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { dieIndex: i };
      scene.add(mesh);
      diceMeshes.push(mesh);
    }

    // 3. 3D 다이스 바구니 (우븐/원목 오픈형 컵)
    const cupGroup = new THREE.Group();
    const cupTex = _createBasketTexture(THREE);
    disposables.push(cupTex);

    const outerCupGeo = new THREE.CylinderGeometry(1.56, 1.15, 1.48, 28, 1, true);
    const outerCupMat = new THREE.MeshStandardMaterial({ map: cupTex, roughness: 0.58, metalness: 0.05 });
    const outerCupMesh = new THREE.Mesh(outerCupGeo, outerCupMat);
    outerCupMesh.castShadow = true;
    outerCupMesh.receiveShadow = true;
    cupGroup.add(outerCupMesh);

    const innerCupGeo = new THREE.CylinderGeometry(1.50, 1.11, 1.44, 28, 1, true);
    const innerCupMat = new THREE.MeshStandardMaterial({ color: '#1a2e26', roughness: 0.9, side: THREE.BackSide });
    const innerCupMesh = new THREE.Mesh(innerCupGeo, innerCupMat);
    cupGroup.add(innerCupMesh);

    const botInnerGeo = new THREE.CircleGeometry(1.12, 24);
    const botInnerMesh = new THREE.Mesh(botInnerGeo, innerCupMat);
    botInnerMesh.rotation.x = -Math.PI / 2;
    botInnerMesh.position.y = -0.71;
    cupGroup.add(botInnerMesh);

    const botOuterGeo = new THREE.CircleGeometry(1.15, 24);
    const botOuterMesh = new THREE.Mesh(botOuterGeo, outerCupMat);
    botOuterMesh.rotation.x = Math.PI / 2;
    botOuterMesh.position.y = -0.74;
    cupGroup.add(botOuterMesh);

    const rimTorusGeo = new THREE.TorusGeometry(1.55, 0.10, 12, 28);
    const rimTorusMat = new THREE.MeshStandardMaterial({ color: '#451d08', roughness: 0.45 });
    const rimTorus = new THREE.Mesh(rimTorusGeo, rimTorusMat);
    rimTorus.rotation.x = Math.PI / 2;
    rimTorus.position.y = 0.74;
    rimTorus.castShadow = true;
    cupGroup.add(rimTorus);

    const bandGeo = new THREE.TorusGeometry(1.22, 0.055, 8, 28);
    const bandMat = new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.35, metalness: 0.25 });
    const bandMesh = new THREE.Mesh(bandGeo, bandMat);
    bandMesh.rotation.x = Math.PI / 2;
    bandMesh.position.y = -0.62;
    cupGroup.add(bandMesh);

    disposables.push(outerCupGeo, outerCupMat, innerCupGeo, innerCupMat, botInnerGeo, botOuterGeo, rimTorusGeo, rimTorusMat, bandGeo, bandMat);
    scene.add(cupGroup);

    // ── 상태 변수 ──
    let phase = 'IDLE_IN_CUP'; // IDLE_IN_CUP | SHAKING | POURING | SHOWCASE
    let keptMask = [false, false, false, false, false];
    let currentValues = [1, 2, 3, 4, 5];

    let shakeSim = null;
    let cupTarget = { x: 0, z: 0.15, vx: 0, vz: 0 };
    let cupCurrent = { x: 0, y: 1.45, z: 0.15, rotX: 0.42, rotZ: 0 };

    // POURING 재생 상태
    let pourAnim = null;
    let showcaseState = null;

    let rafId = null;
    let lastFrameMs = performance.now();
    let isDestroyed = false;

    let lastW = 0;
    let lastH = 0;

    const resize = () => {
      if (isDestroyed || !canvasEl.parentElement) return;
      const rect = canvasEl.parentElement.getBoundingClientRect();
      const w = Math.max(120, Math.floor(rect.width));
      const h = Math.max(120, Math.floor(rect.height));
      if (lastW !== w || lastH !== h) {
        lastW = w;
        lastH = h;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // 모바일 좁은 화면(aspect < 1.2)에서는 시야각을 넓혀 좌우 5개 쇼케이스 주사위가 모두 한눈에 들어오도록 보정
        const fovBoost = w / h < 1.2 ? 44 : 38;
        camera.fov = fovBoost;
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
      }
    };

    const resizeObs = (typeof ResizeObserver !== 'undefined')
      ? new ResizeObserver(resize)
      : null;
    if (resizeObs && canvasEl.parentElement) resizeObs.observe(canvasEl.parentElement);
    window.addEventListener('resize', resize);
    resize();

    function _applyDiePose(idx, st) {
      const m = diceMeshes[idx];
      if (!m || !st) return;
      m.position.set(st.x, st.y, st.z);
      m.quaternion.set(st.qx, st.qy, st.qz, st.qw);
    }

    function _layoutIdleCup(kept, values) {
      keptMask = [...kept];
      currentValues = [...values];
      const active = [];
      for (let i = 0; i < 5; i++) {
        diceMeshes[i].visible = !keptMask[i];
        if (!keptMask[i]) active.push(i);
      }

      cupGroup.visible = true;
      cupCurrent = { x: 0, y: 1.38, z: 0.12, rotX: 0.56, rotZ: 0 };
      cupGroup.position.set(cupCurrent.x, cupCurrent.y, cupCurrent.z);
      cupGroup.rotation.set(cupCurrent.rotX, 0, cupCurrent.rotZ);
      cupGroup.scale.set(1, 1, 1);

      const offsets = [
        [-0.45, -0.32, 0.2],
        [0.45, -0.32, -0.1],
        [0, 0.42, 0.15],
        [-0.38, 0.32, -0.18],
        [0.4, 0.35, 0.08]
      ];
      active.forEach((idx, rank) => {
        const off = offsets[rank % offsets.length];
        const q = getRestQuatForFace(currentValues[idx] || (idx + 1), (rank - 2) * 0.35);
        diceMeshes[idx].position.set(
          cupCurrent.x + off[0],
          cupCurrent.y + 0.05 + rank * 0.14,
          cupCurrent.z + off[1] * 0.8 + 0.18
        );
        diceMeshes[idx].quaternion.set(q.x, q.y, q.z, q.w);
        diceMeshes[idx].scale.set(0.84, 0.84, 0.84);
      });
    }

    function _computeShowcaseTargets(kept, values) {
      const active = [];
      for (let i = 0; i < 5; i++) {
        if (!kept[i]) active.push(i);
      }
      active.sort((a, b) => (values[a] - values[b]) || (a - b));

      const count = active.length;
      const spreadX = Math.min(1.22, 4.75 / Math.max(1, count));
      const targets = {};

      // 카메라 시선 직선 위 t=0.36 지점 (바닥에서 화면 쪽으로 가까이 날아오면서 여백 유지)
      const camVec = {
        x: CAM_TARGET.x + (CAM_POS.x - CAM_TARGET.x) * 0.36,
        y: CAM_TARGET.y + (CAM_POS.y - CAM_TARGET.y) * 0.36,
        z: CAM_TARGET.z + (CAM_POS.z - CAM_TARGET.z) * 0.36
      };

      active.forEach((dieIdx, rank) => {
        const pos = {
          x: (rank - (count - 1) / 2) * spreadX,
          y: camVec.y,
          z: camVec.z
        };
        const q = getShowcaseQuatForFace(values[dieIdx] || 1, CAM_POS, pos);
        targets[dieIdx] = { pos, q, rank };
      });
      return { active, targets };
    }

    function _beginShowcase(kept, values, onShowcaseReady) {
      phase = 'SHOWCASE';
      cupGroup.visible = false;
      keptMask = [...kept];
      currentValues = [...values];
      for (let i = 0; i < 5; i++) {
        diceMeshes[i].visible = !keptMask[i];
      }

      const { active, targets } = _computeShowcaseTargets(keptMask, currentValues);
      const startMap = {};
      active.forEach((idx) => {
        const m = diceMeshes[idx];
        m.visible = true;
        startMap[idx] = {
          pos: { x: m.position.x, y: m.position.y, z: m.position.z },
          q: { x: m.quaternion.x, y: m.quaternion.y, z: m.quaternion.z, w: m.quaternion.w },
          soundPlayed: false
        };
      });

      showcaseState = {
        startTime: performance.now(),
        durationMs: 520,
        staggerMs: 48,
        active,
        startMap,
        targets,
        readyFired: false,
        onReady: onShowcaseReady
      };
    }

    function _playPourSequence(frames, impacts, kept, values, cupStartPose, onComplete) {
      phase = 'POURING';
      keptMask = [...kept];
      currentValues = [...values];
      for (let i = 0; i < 5; i++) {
        diceMeshes[i].visible = !keptMask[i];
        diceMeshes[i].scale.set(1, 1, 1);
      }
      cupGroup.visible = true;
      pourAnim = {
        startTime: performance.now(),
        frames,
        impacts,
        nextImpactIdx: 0,
        durationMs: Math.max(550, (frames.length - 1) * (1000 / 30)),
        settleHoldMs: 220,
        cupStart: cupStartPose || { ...cupCurrent },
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
        cupCurrent.x += (cupTarget.x - cupCurrent.x) * Math.min(1, dt * 20);
        cupCurrent.z += (cupTarget.z - cupCurrent.z) * Math.min(1, dt * 20);
        cupCurrent.y += (2.15 - cupCurrent.y) * Math.min(1, dt * 14);
        const vx = (cupCurrent.x - prevX) / dt;
        const vz = (cupCurrent.z - prevZ) / dt;
        cupCurrent.rotZ = Math.max(-0.42, Math.min(0.42, -vx * 0.035));
        cupCurrent.rotX = Math.max(-0.15, Math.min(0.68, 0.35 + vz * 0.03));

        cupGroup.visible = true;
        cupGroup.position.set(cupCurrent.x, cupCurrent.y, cupCurrent.z);
        cupGroup.rotation.set(cupCurrent.rotX, 0, cupCurrent.rotZ);

        const cupRotQ = _quatFromEulerXYZ(cupCurrent.rotX * 0.45, 0, cupCurrent.rotZ * 0.45);
        shakeSim.setCup(cupCurrent.x, cupCurrent.y, cupCurrent.z, vx, vz, true, cupRotQ);
        const hits = shakeSim.step();
        if (hits.length > 0 && typeof Sound !== 'undefined' && Sound.playDiceRattle) {
          const speedRatio = Math.min(1, Math.hypot(vx, vz) / 18 + 0.35);
          Sound.playDiceRattle(speedRatio);
        }

        for (let i = 0; i < 5; i++) {
          if (keptMask[i]) continue;
          const st = shakeSim.getState(i);
          if (st) _applyDiePose(i, st);
        }
      } else if (phase === 'POURING' && pourAnim) {
        const elapsed = Math.max(0, now - pourAnim.startTime);

        // 1) 바구니가 앞쪽으로 기울어 쏟아지며 원목 테두리 위로 깔끔히 빠지는 연출 (340ms)
        const cupExitP = Math.min(1, elapsed / 340);
        const easeOut = 1 - Math.pow(1 - cupExitP, 3);
        const cs = pourAnim.cupStart;
        if (cupExitP < 1) {
          cupGroup.visible = true;
          cupGroup.position.set(
            cs.x - easeOut * 4.2,
            cs.y + 0.55 + Math.sin(cupExitP * Math.PI) * 1.45 + easeOut * 3.1,
            cs.z - easeOut * 3.4
          );
          cupGroup.rotation.set(
            cs.rotX + easeOut * 1.45,
            0,
            cs.rotZ + easeOut * 0.5
          );
          cupGroup.scale.setScalar(1 - easeOut * 0.28);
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

        // 3) 30fps 물리 키프레임 -> 부드러운 Slerp 보간
        const frames = pourAnim.frames;
        const floatIdx = Math.min(frames.length - 1, (elapsedSec * 30));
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

        // 4) 다 멈춘 후 잠깐의 정적(220ms) -> 화면 앞으로 정렬 쇼케이스
        if (!pourAnim.transitionStarted && elapsed >= pourAnim.durationMs + pourAnim.settleHoldMs) {
          pourAnim.transitionStarted = true;
          const cb = pourAnim.onComplete;
          pourAnim = null;
          _beginShowcase(keptMask, currentValues, cb);
        }
      } else if (phase === 'SHOWCASE' && showcaseState) {
        const elapsed = Math.max(0, now - showcaseState.startTime);
        let allDone = true;

        showcaseState.active.forEach((idx, order) => {
          const stDelay = order * showcaseState.staggerMs;
          const rawT = Math.max(0, Math.min(1, (elapsed - stDelay) / showcaseState.durationMs));
          const ease = 1 - Math.pow(1 - rawT, 3);
          const s = showcaseState.startMap[idx];
          const t = showcaseState.targets[idx];
          if (!s || !t) return;

          if (rawT > 0.05 && !s.soundPlayed) {
            s.soundPlayed = true;
            if (typeof Sound !== 'undefined' && Sound.playDiceAlign) {
              Sound.playDiceAlign(order);
            }
          }

          vA.set(s.pos.x, s.pos.y, s.pos.z);
          vB.set(t.pos.x, t.pos.y, t.pos.z);
          vA.lerp(vB, ease);
          // 포물선 아크로 화면 앞으로 솟아오름
          vA.y += Math.sin(rawT * Math.PI) * 0.65;

          qA.set(s.q.x, s.q.y, s.q.z, s.q.w);
          qB.set(t.q.x, t.q.y, t.q.z, t.q.w);
          qA.slerp(qB, ease);

          const m = diceMeshes[idx];
          m.position.copy(vA);
          m.quaternion.copy(qA);
          const scale = 1 + ease * 0.04;
          m.scale.setScalar(scale);

          if (rawT < 1) allDone = false;
        });

        if (allDone && !showcaseState.readyFired) {
          showcaseState.readyFired = true;
          const cb = showcaseState.onReady;
          showcaseState.onReady = null;
          if (typeof cb === 'function') cb();
        }
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(tick);

    /* ── 외부 컨트롤 메서드 ── */
    return {
      getPhase() { return phase; },

      setTurnStart(kept, values) {
        if (shakeSim) { shakeSim.free(); shakeSim = null; }
        pourAnim = null;
        showcaseState = null;
        phase = 'IDLE_IN_CUP';
        _layoutIdleCup(kept, values);
      },

      startShake(kept, values) {
        if (shakeSim) { shakeSim.free(); shakeSim = null; }
        pourAnim = null;
        showcaseState = null;
        phase = 'SHAKING';
        keptMask = [...kept];
        currentValues = [...(values || currentValues)];
        cupTarget = { x: 0, z: 0.15, vx: 0, vz: 0 };
        cupCurrent = { x: 0, y: 2.15, z: 0.15, rotX: 0.34, rotZ: 0 };

        const activeIndices = [];
        const initStates = {};
        for (let i = 0; i < 5; i++) {
          diceMeshes[i].visible = !keptMask[i];
          diceMeshes[i].scale.set(1, 1, 1);
          if (!keptMask[i]) {
            activeIndices.push(i);
            const rank = activeIndices.length - 1;
            const ang = (rank / Math.max(1, 5)) * Math.PI * 2;
            const q = _quatFromEulerXYZ(Math.random() * 6, Math.random() * 6, Math.random() * 6);
            initStates[i] = {
              x: Math.cos(ang) * 0.48,
              y: 2.05 + rank * 0.22,
              z: 0.15 + Math.sin(ang) * 0.48,
              qx: q.x, qy: q.y, qz: q.z, qw: q.w,
              vx: (Math.random() - 0.5) * 3.0,
              vy: 0.5,
              vz: (Math.random() - 0.5) * 3.0,
              wx: (Math.random() - 0.5) * 14,
              wy: (Math.random() - 0.5) * 14,
              wz: (Math.random() - 0.5) * 14
            };
          }
        }
        shakeSim = _createSimWorld(activeIndices, initStates);
      },

      setCupDragTarget(nx, nz, vx, vz) {
        // nx, nz ∈ [-1, 1] 정규화 좌표를 바구니 안전 이동 반경 내로 매핑
        cupTarget.x = Math.max(-2.1, Math.min(2.1, (nx || 0) * 2.0));
        cupTarget.z = Math.max(-1.2, Math.min(1.4, (nz || 0) * 1.15 + 0.15));
        cupTarget.vx = Math.max(-22, Math.min(22, vx || 0));
        cupTarget.vz = Math.max(-22, Math.min(22, vz || 0));
      },

      releaseAndSimulatePour(kept, throwVx, throwVz, onComplete) {
        keptMask = [...kept];
        const activeIndices = [];
        const snapStates = {};
        for (let i = 0; i < 5; i++) {
          if (!keptMask[i]) {
            activeIndices.push(i);
            const st = shakeSim ? shakeSim.getState(i) : null;
            if (st) {
              snapStates[i] = st;
            } else {
              const m = diceMeshes[i];
              snapStates[i] = {
                x: m.position.x, y: Math.max(1.8, m.position.y), z: m.position.z,
                qx: m.quaternion.x, qy: m.quaternion.y, qz: m.quaternion.z, qw: m.quaternion.w,
                vx: 0, vy: 0, vz: 0, wx: 8, wy: 6, wz: 8
              };
            }
          }
        }
        if (shakeSim) { shakeSim.free(); shakeSim = null; }

        const sim = _createSimWorld(activeIndices, snapStates);
        sim.setCup(cupCurrent.x, cupCurrent.y, cupCurrent.z, 0, 0, false);
        sim.applyPourImpulse(
          Math.max(-12, Math.min(12, throwVx || 0)),
          Math.max(-10, Math.min(10, throwVz || 0))
        );

        const frames = [];
        const impacts = [];
        let sleepStreak = 0;
        const maxSteps = 150;

        for (let step = 0; step < maxSteps; step++) {
          const hits = sim.step();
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

          if (step > 25 && sim.isAllSleeping()) {
            sleepStreak++;
            if (sleepStreak >= 5) break;
          } else {
            sleepStreak = 0;
          }
          if (step === 105) {
            sim.nudgeCockedDice();
          }
        }

        // 최종 정지 쿼터니언에서 실제 위를 향한 주사위 눈(1~6) 정밀 판독
        const finalFrame = frames[frames.length - 1] || {};
        const settledMap = {};
        activeIndices.forEach((idx) => {
          const st = sim.getState(idx);
          if (st) {
            const { val, dot } = readTopFaceFromQuat(st.qx, st.qy, st.qz, st.qw);
            settledMap[idx] = val;
            if (dot < 0.96) {
              // 미세 기울어짐 시 정지 프레임만 평평하게 안착 보정
              const flatQ = getRestQuatForFace(val, Math.atan2(st.qy, st.qw) * 2);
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
          }
        });
        sim.free();

        const mergedValues = [...currentValues];
        Object.keys(settledMap).forEach((k) => {
          mergedValues[Number(k)] = settledMap[k];
        });

        _playPourSequence(frames, impacts, keptMask, mergedValues, { ...cupCurrent }, onComplete);

        return {
          settledMap,
          pourFrames: frames,
          impactEvents: impacts.slice(0, 24)
        };
      },

      playRemotePour(kept, values, payload, onComplete) {
        if (shakeSim) { shakeSim.free(); shakeSim = null; }
        if (payload && Array.isArray(payload.pourFrames) && payload.pourFrames.length > 1) {
          _playPourSequence(
            payload.pourFrames,
            Array.isArray(payload.impactEvents) ? payload.impactEvents : [],
            kept,
            values,
            { ...cupCurrent },
            onComplete
          );
          return;
        }
        // 폴백: 스냅샷이나 구버전 패킷 수신 시 즉시 쇼케이스
        _beginShowcase(kept, values, onComplete);
      },

      syncKeptState(kept, values, rollsLeft) {
        keptMask = [...kept];
        currentValues = [...values];
        if (rollsLeft === 3 || phase === 'IDLE_IN_CUP') {
          _layoutIdleCup(keptMask, currentValues);
          return;
        }
        if (phase === 'SHOWCASE') {
          _beginShowcase(keptMask, currentValues, null);
        }
      },

      pickShowcaseDie(clientX, clientY) {
        if (phase !== 'SHOWCASE') return null;
        const rect = canvasEl.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
        const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
        const visibleMeshes = diceMeshes.filter((_, idx) => !keptMask[idx] && diceMeshes[idx].visible);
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
    readTopFaceFromQuat,
    getRestQuatForFace,
    getShowcaseQuatForFace,
    _FallbackPhysicsWorld
  };
})();

if (typeof window !== 'undefined') {
  window.YachtDice3D = YachtDice3D;
}
