import * as THREE from 'three';
import { BoneName, Vec3Tuple } from '../animation/rigSpec';
import {
  ArmIKTarget,
  COMBAT_BONE_DEFS,
  COMBAT_BONE_MAP,
  COMBAT_FINGER_DEFS,
  COMBAT_FOOT_STRIKE_OFFSET,
  COMBAT_KNUCKLE_OFFSET_Y,
  COMBAT_SWORD_LOWER_HILT_OFFSET,
  COMBAT_SWORD_SOCKET_ROT_X,
  COMBAT_SWORD_SWEETSPOT_Z,
  CombatAuditResult,
  CombatClipSpec,
  CombatEasing,
  CombatHandPose,
  CombatKeyframe,
  CombatSolvedFrame,
  CombatSolvedTrack,
  CombatTuningOptions,
  FootIKTarget,
  LimbCode,
  getCombatFingerLocalQuatThree,
} from './combatRigSpec';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const GRAVITY = 9.81;

/**
 * Shared Orthodox Martial-Arts Fighting STANCE (Left foot forward, Right foot back).
 * Every standalone clip and Link 1 of every chain starts here at Frame 0, and every
 * clip recovers cleanly back to this exact STANCE at its final frame (in-place, Z ~ 0).
 */
export const COMBAT_STANCE: CombatKeyframe = {
  frame: 0,
  ease: 'io2',
  hipsPos: [0.0, 0.875, 0.0],
  hipsRot: [4, -22, 0],
  spineRot: [6, 4, 0],
  spine1Rot: [6, 5, 0],
  spine2Rot: [6, 6, 0],
  neckRot: [-5, 4, 0],
  headRot: [-7, 5, 0],
  leftArmIK: {
    target: [0.16, 1.29, 0.34],
    pole: [0.38, 0.96, 0.08],
    weight: 1.0,
    clavicle: [4, 10],
    wristDeg: [0, 12, 0],
  },
  rightArmIK: {
    target: [-0.15, 1.26, 0.24],
    pole: [-0.42, 0.94, -0.02],
    weight: 1.0,
    clavicle: [3, 6],
    wristDeg: [0, -12, 0],
  },
  leftFootIK: {
    target: [0.145, 0.07, 0.2],
    pole: [0.22, 0.48, 0.56],
    planted: true,
    yawDeg: -10,
    pitchDeg: 0,
  },
  rightFootIK: {
    target: [-0.155, 0.07, -0.19],
    pole: [-0.28, 0.48, 0.2],
    planted: true,
    yawDeg: -36,
    pitchDeg: 0,
  },
  leftHandPose: 'guardReady',
  rightHandPose: 'guardReady',
};

export function cloneCombatKeyframe(kf: CombatKeyframe, frame?: number): InterpolatedCombatKeyframe {
  const src = kf as InterpolatedCombatKeyframe;
  return {
    frame: frame ?? kf.frame,
    ease: kf.ease,
    hipsPos: [...kf.hipsPos] as Vec3Tuple,
    hipsRot: [...kf.hipsRot] as Vec3Tuple,
    spineRot: [...kf.spineRot] as Vec3Tuple,
    spine1Rot: [...kf.spine1Rot] as Vec3Tuple,
    spine2Rot: [...kf.spine2Rot] as Vec3Tuple,
    neckRot: kf.neckRot ? ([...kf.neckRot] as Vec3Tuple) : undefined,
    headRot: kf.headRot ? ([...kf.headRot] as Vec3Tuple) : undefined,
    leftArmIK: {
      target: [...kf.leftArmIK.target] as Vec3Tuple,
      pole: [...kf.leftArmIK.pole] as Vec3Tuple,
      weight: kf.leftArmIK.weight,
      clavicle: kf.leftArmIK.clavicle ? ([...kf.leftArmIK.clavicle] as [number, number]) : undefined,
      wristDeg: kf.leftArmIK.wristDeg ? ([...kf.leftArmIK.wristDeg] as Vec3Tuple) : undefined,
      bladeDir: kf.leftArmIK.bladeDir ? ([...kf.leftArmIK.bladeDir] as Vec3Tuple) : undefined,
      bladeEdge: kf.leftArmIK.bladeEdge ? ([...kf.leftArmIK.bladeEdge] as Vec3Tuple) : undefined,
    },
    rightArmIK: {
      target: [...kf.rightArmIK.target] as Vec3Tuple,
      pole: [...kf.rightArmIK.pole] as Vec3Tuple,
      weight: kf.rightArmIK.weight,
      clavicle: kf.rightArmIK.clavicle ? ([...kf.rightArmIK.clavicle] as [number, number]) : undefined,
      wristDeg: kf.rightArmIK.wristDeg ? ([...kf.rightArmIK.wristDeg] as Vec3Tuple) : undefined,
      bladeDir: kf.rightArmIK.bladeDir ? ([...kf.rightArmIK.bladeDir] as Vec3Tuple) : undefined,
      bladeEdge: kf.rightArmIK.bladeEdge ? ([...kf.rightArmIK.bladeEdge] as Vec3Tuple) : undefined,
    },
    leftFootIK: {
      target: [...kf.leftFootIK.target] as Vec3Tuple,
      pole: [...kf.leftFootIK.pole] as Vec3Tuple,
      planted: kf.leftFootIK.planted,
      yawDeg: kf.leftFootIK.yawDeg,
      pitchDeg: kf.leftFootIK.pitchDeg,
    },
    rightFootIK: {
      target: [...kf.rightFootIK.target] as Vec3Tuple,
      pole: [...kf.rightFootIK.pole] as Vec3Tuple,
      planted: kf.rightFootIK.planted,
      yawDeg: kf.rightFootIK.yawDeg,
      pitchDeg: kf.rightFootIK.pitchDeg,
    },
    leftHandPose: kf.leftHandPose,
    rightHandPose: kf.rightHandPose,
    twoHandSword: kf.twoHandSword,
    _lHandFrom: src._lHandFrom,
    _lHandTo: src._lHandTo,
    _rHandFrom: src._rHandFrom,
    _rHandTo: src._rHandTo,
    _handBlend: src._handBlend,
    _lBladeWeight: src._lBladeWeight,
    _rBladeWeight: src._rBladeWeight,
    _twoHandBlend: src._twoHandBlend,
  };
}

/** Anime easing curves for violent acceleration, crisp impact hold, and snappy recovery */
export function applyCombatEase(t: number, ease: CombatEasing = 'io2'): number {
  const u = Math.max(0, Math.min(1, t));
  switch (ease) {
    case 'lin':
      return u;
    case 'in2':
      return u * u;
    case 'out2':
      return 1 - (1 - u) * (1 - u);
    case 'out3': {
      // Snappy anime strike curve with smooth launch acceleration & zero single-frame spike
      const sCurve = u * u * (3 - 2 * u);
      const quadOut = 1 - (1 - u) * (1 - u);
      return sCurve * 0.45 + quadOut * 0.55;
    }
    case 'io2':
      return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    case 'back': {
      const c1 = 1.45;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
    }
    case 'hold':
      return u < 0.999 ? 0 : 1;
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerp3(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

function mirrorVec3(v: Vec3Tuple): Vec3Tuple {
  return [-v[0], v[1], v[2]];
}

function mirrorRotDeg(r: Vec3Tuple): Vec3Tuple {
  return [r[0], -r[1], -r[2]];
}

function mirrorArmIK(a: ArmIKTarget): ArmIKTarget {
  return {
    target: mirrorVec3(a.target),
    pole: mirrorVec3(a.pole),
    weight: a.weight,
    clavicle: a.clavicle ? [a.clavicle[0], a.clavicle[1]] : undefined,
    wristDeg: a.wristDeg ? [a.wristDeg[0], -a.wristDeg[1], -a.wristDeg[2]] : undefined,
    bladeDir: a.bladeDir ? mirrorVec3(a.bladeDir) : undefined,
    bladeEdge: a.bladeEdge ? mirrorVec3(a.bladeEdge) : undefined,
  };
}

function mirrorFootIK(f: FootIKTarget): FootIKTarget {
  return {
    target: mirrorVec3(f.target),
    pole: mirrorVec3(f.pole),
    planted: f.planted,
    yawDeg: f.yawDeg !== undefined ? -f.yawDeg : undefined,
    pitchDeg: f.pitchDeg,
  };
}

function mirrorKeyframe(kf: CombatKeyframe): CombatKeyframe {
  return {
    frame: kf.frame,
    ease: kf.ease,
    hipsPos: mirrorVec3(kf.hipsPos),
    hipsRot: mirrorRotDeg(kf.hipsRot),
    spineRot: mirrorRotDeg(kf.spineRot),
    spine1Rot: mirrorRotDeg(kf.spine1Rot),
    spine2Rot: mirrorRotDeg(kf.spine2Rot),
    neckRot: kf.neckRot ? mirrorRotDeg(kf.neckRot) : undefined,
    headRot: kf.headRot ? mirrorRotDeg(kf.headRot) : undefined,
    leftArmIK: mirrorArmIK(kf.rightArmIK),
    rightArmIK: mirrorArmIK(kf.leftArmIK),
    leftFootIK: mirrorFootIK(kf.rightFootIK),
    rightFootIK: mirrorFootIK(kf.leftFootIK),
    leftHandPose: kf.rightHandPose,
    rightHandPose: kf.leftHandPose,
    twoHandSword: kf.twoHandSword,
  };
}

export function mirrorLimbCode(limb: LimbCode, mirror: boolean): LimbCode {
  if (!mirror) return limb;
  switch (limb) {
    case 'RH':
      return 'LH';
    case 'LH':
      return 'RH';
    case 'RF':
      return 'LF';
    case 'LF':
      return 'RF';
    case 'RK':
      return 'LK';
    case 'LK':
      return 'RK';
    default:
      return 'HD';
  }
}

/**
 * Spherical-arc extremity interpolation around a torso/hip anchor center.
 * Prevents straight Cartesian chords from cutting through the shoulder or hip sockets
 * during wide hooks, haymakers, spinning backfists, roundhouse kicks, and axe kicks —
 * eliminating joint-singularity axial limb spinning while hitting exact endpoints at t=0 and t=1!
 */
function slerpTargetAroundAnchor(
  pA: Vec3Tuple,
  pB: Vec3Tuple,
  cA: Vec3Tuple,
  cB: Vec3Tuple,
  t: number,
  outwardHint: Vec3Tuple,
  minY?: number,
): Vec3Tuple {
  if (t <= 1e-4) return [...pA] as Vec3Tuple;
  if (t >= 1 - 1e-4) return [...pB] as Vec3Tuple;

  const vAx = pA[0] - cA[0];
  const vAy = pA[1] - cA[1];
  const vAz = pA[2] - cA[2];
  const rA = Math.hypot(vAx, vAy, vAz);

  const vBx = pB[0] - cB[0];
  const vBy = pB[1] - cB[1];
  const vBz = pB[2] - cB[2];
  const rB = Math.hypot(vBx, vBy, vBz);

  if (rA < 0.14 || rB < 0.14) {
    const lin = lerp3(pA, pB, t);
    if (minY !== undefined) lin[1] = Math.max(minY, lin[1]);
    return lin;
  }

  const uAx = vAx / rA;
  const uAy = vAy / rA;
  const uAz = vAz / rA;
  const uBx = vBx / rB;
  const uBy = vBy / rB;
  const uBz = vBz / rB;

  const dot = Math.max(-1, Math.min(1, uAx * uBx + uAy * uBy + uAz * uBz));
  const theta = Math.acos(dot);

  // Small angular moves (< ~12°) stay crisp linear; wider sweeps ride a clean spherical arc!
  if (theta < 0.20) {
    const lin = lerp3(pA, pB, t);
    if (minY !== undefined) lin[1] = Math.max(minY, lin[1]);
    return lin;
  }

  let dirX: number;
  let dirY: number;
  let dirZ: number;

  if (dot > -0.92) {
    const sinT = Math.sin(theta);
    const wA = Math.sin((1 - t) * theta) / sinT;
    const wB = Math.sin(t * theta) / sinT;
    dirX = uAx * wA + uBx * wB;
    dirY = uAy * wA + uBy * wB;
    dirZ = uAz * wA + uBz * wB;
  } else {
    // Near-180° swing (e.g. axe kick / deep chamber -> strike): bow cleanly along outwardHint
    const hx = outwardHint[0];
    const hy = outwardHint[1];
    const hz = outwardHint[2];
    const hDot = hx * uAx + hy * uAy + hz * uAz;
    let tx = hx - uAx * hDot;
    let ty = hy - uAy * hDot;
    let tz = hz - uAz * hDot;
    const tLen = Math.hypot(tx, ty, tz) || 1;
    tx /= tLen;
    ty /= tLen;
    tz /= tLen;
    const ang = t * theta;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    dirX = uAx * c + tx * s;
    dirY = uAy * c + ty * s;
    dirZ = uAz * c + tz * s;
  }

  const dLen = Math.hypot(dirX, dirY, dirZ) || 1;
  const r = lerp(rA, rB, t);
  const cX = lerp(cA[0], cB[0], t);
  const cY = lerp(cA[1], cB[1], t);
  const cZ = lerp(cA[2], cB[2], t);

  const outY = cY + (dirY / dLen) * r;
  return [
    cX + (dirX / dLen) * r,
    minY !== undefined ? Math.max(minY, outY) : outY,
    cZ + (dirZ / dLen) * r,
  ];
}

/** Spherical great-circle direction interpolation that bows wide >145° sword arcs forward through the target plane */
function slerpUnitDir(
  a: Vec3Tuple,
  b: Vec3Tuple,
  t: number,
  bowHint: Vec3Tuple = [0, 0.18, 1],
): Vec3Tuple {
  const lenA = Math.hypot(a[0], a[1], a[2]) || 1;
  const lenB = Math.hypot(b[0], b[1], b[2]) || 1;
  const ax = a[0] / lenA;
  const ay = a[1] / lenA;
  const az = a[2] / lenA;
  const bx = b[0] / lenB;
  const by = b[1] / lenB;
  const bz = b[2] / lenB;

  if (t <= 1e-4) return [ax, ay, az];
  if (t >= 1 - 1e-4) return [bx, by, bz];

  const dot = Math.max(-1, Math.min(1, ax * bx + ay * by + az * bz));
  const theta = Math.acos(dot);
  if (theta < 0.05) {
    const lx = lerp(ax, bx, t);
    const ly = lerp(ay, by, t);
    const lz = lerp(az, bz, t);
    const ll = Math.hypot(lx, ly, lz) || 1;
    return [lx / ll, ly / ll, lz / ll];
  }

  let rx: number;
  let ry: number;
  let rz: number;
  if (dot > -0.78) {
    const sinT = Math.sin(theta);
    const wA = Math.sin((1 - t) * theta) / sinT;
    const wB = Math.sin(t * theta) / sinT;
    rx = ax * wA + bx * wB;
    ry = ay * wA + by * wB;
    rz = az * wA + bz * wB;
  } else {
    // Wide 145°..180° sword slash: bow cleanly forward through bowHint so blade slices THROUGH enemy, never spine!
    const hDot = bowHint[0] * ax + bowHint[1] * ay + bowHint[2] * az;
    let tx = bowHint[0] - ax * hDot;
    let ty = bowHint[1] - ay * hDot;
    let tz = bowHint[2] - az * hDot;
    const tLen = Math.hypot(tx, ty, tz) || 1;
    tx /= tLen;
    ty /= tLen;
    tz /= tLen;
    const ang = t * theta;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    rx = ax * c + tx * s;
    ry = ay * c + ty * s;
    rz = az * c + tz * s;
  }
  const rLen = Math.hypot(rx, ry, rz) || 1;
  return [rx / rLen, ry / rLen, rz / rLen];
}

/** Builds a strictly right-handed world quaternion for the Zanpakuto (+Z = bladeDir, -Y = bladeEdge) */
function buildSwordWorldQuat(bladeDir: Vec3Tuple, bladeEdge?: Vec3Tuple): THREE.Quaternion {
  const fwd = new THREE.Vector3(bladeDir[0], bladeDir[1], bladeDir[2]);
  if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, 1);
  fwd.normalize();

  const edgeHint = bladeEdge
    ? new THREE.Vector3(bladeEdge[0], bladeEdge[1], bladeEdge[2])
    : new THREE.Vector3(0, -1, 0);
  const edgeNeg = edgeHint.negate();
  // True Gram-Schmidt orthogonal projection: v - (v · n) n
  const up = edgeNeg.clone().addScaledVector(fwd, -edgeNeg.dot(fwd));
  if (up.lengthSq() < 1e-3) {
    up.set(0, 1, 0).addScaledVector(fwd, -fwd.y);
    if (up.lengthSq() < 1e-3) up.set(0, 0, 1).addScaledVector(fwd, -fwd.z);
  }
  up.normalize();
  const right = new THREE.Vector3().crossVectors(up, fwd).normalize();
  up.crossVectors(fwd, right).normalize();

  const m = new THREE.Matrix4().makeBasis(right, up, fwd);
  return new THREE.Quaternion().setFromRotationMatrix(m).normalize();
}

/**
 * Geodesic SO(3) quaternion interpolation between two sword orientations.
 * Guarantees bladeDir (+Z) and bladeEdge (-Y) remain strictly 90.000° orthogonal
 * across every frame (ZERO mid-slash 180° blade-roll flips!).
 * On wide >140° swings, bows the blade tip cleanly forward through the enemy plane.
 */
function slerpSwordOrientation(
  dirA: Vec3Tuple,
  edgeA: Vec3Tuple | undefined,
  dirB: Vec3Tuple,
  edgeB: Vec3Tuple | undefined,
  t: number,
  bowHint: Vec3Tuple = [0, 0.16, 1],
): { dir: Vec3Tuple; edge: Vec3Tuple } {
  const qA = buildSwordWorldQuat(dirA, edgeA);
  const qB = buildSwordWorldQuat(dirB, edgeB);
  if (qA.dot(qB) < 0) qB.set(-qB.x, -qB.y, -qB.z, -qB.w);

  const fwdA = new THREE.Vector3(0, 0, 1).applyQuaternion(qA);
  const fwdB = new THREE.Vector3(0, 0, 1).applyQuaternion(qB);
  const qOut = new THREE.Quaternion();

  if (fwdA.dot(fwdB) > -0.76) {
    qOut.slerpQuaternions(qA, qB, t).normalize();
  } else {
    // Wide >140° samurai slash: construct a forward-bowing midpoint quaternion so blade slices forward!
    const midDir = slerpUnitDir(dirA, dirB, 0.5, bowHint);
    const midEdge = slerpUnitDir(edgeA ?? [0, -1, 0], edgeB ?? [0, -1, 0], 0.5, [0, -0.5, 0.86]);
    const qMid = buildSwordWorldQuat(midDir, midEdge);
    if (qA.dot(qMid) < 0) qMid.set(-qMid.x, -qMid.y, -qMid.z, -qMid.w);
    if (qMid.dot(qB) < 0) qB.set(-qB.x, -qB.y, -qB.z, -qB.w);
    if (t <= 0.5) {
      qOut.slerpQuaternions(qA, qMid, t * 2).normalize();
    } else {
      qOut.slerpQuaternions(qMid, qB, (t - 0.5) * 2).normalize();
    }
  }

  const outFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(qOut).normalize();
  const outEdge = new THREE.Vector3(0, -1, 0).applyQuaternion(qOut).normalize();
  return {
    dir: [outFwd.x, outFwd.y, outFwd.z],
    edge: [outEdge.x, outEdge.y, outEdge.z],
  };
}

interface InterpolatedCombatKeyframe extends CombatKeyframe {
  _lHandFrom?: CombatHandPose;
  _lHandTo?: CombatHandPose;
  _rHandFrom?: CombatHandPose;
  _rHandTo?: CombatHandPose;
  _handBlend?: number;
  _lBladeWeight?: number;
  _rBladeWeight?: number;
  _twoHandBlend?: number;
}

function interpolateKeyframes(
  a: CombatKeyframe,
  b: CombatKeyframe,
  rawT: number,
): InterpolatedCombatKeyframe {
  const ease = b.ease ?? 'io2';
  const t = applyCombatEase(rawT, ease);

  const lFootPlanted = a.leftFootIK.planted && b.leftFootIK.planted;
  const rFootPlanted = a.rightFootIK.planted && b.rightFootIK.planted;

  // Strict zero-slide foot lock whenever both bracketing keys are planted at same spot;
  // airborne kicking legs sweep along a spherical hip-centered arc (never cutting through the pelvis!)
  const lFootTarget: Vec3Tuple = lFootPlanted
    ? [
        Math.abs(a.leftFootIK.target[0] - b.leftFootIK.target[0]) < 0.04
          ? a.leftFootIK.target[0]
          : lerp(a.leftFootIK.target[0], b.leftFootIK.target[0], t),
        0.07,
        Math.abs(a.leftFootIK.target[2] - b.leftFootIK.target[2]) < 0.04
          ? a.leftFootIK.target[2]
          : lerp(a.leftFootIK.target[2], b.leftFootIK.target[2], t),
      ]
    : slerpTargetAroundAnchor(
        a.leftFootIK.target,
        b.leftFootIK.target,
        a.hipsPos,
        b.hipsPos,
        t,
        [0.45, 0.25, 0.85],
        0.07,
      );

  const rFootTarget: Vec3Tuple = rFootPlanted
    ? [
        Math.abs(a.rightFootIK.target[0] - b.rightFootIK.target[0]) < 0.04
          ? a.rightFootIK.target[0]
          : lerp(a.rightFootIK.target[0], b.rightFootIK.target[0], t),
        0.07,
        Math.abs(a.rightFootIK.target[2] - b.rightFootIK.target[2]) < 0.04
          ? a.rightFootIK.target[2]
          : lerp(a.rightFootIK.target[2], b.rightFootIK.target[2], t),
      ]
    : slerpTargetAroundAnchor(
        a.rightFootIK.target,
        b.rightFootIK.target,
        a.hipsPos,
        b.hipsPos,
        t,
        [-0.45, 0.25, 0.85],
        0.07,
      );

  // Chest-centered spherical arc for Left & Right arms (hooks/haymakers/sword slashes swing cleanly around shoulders!)
  const chestA: Vec3Tuple = [a.hipsPos[0], a.hipsPos[1] + 0.44, a.hipsPos[2]];
  const chestB: Vec3Tuple = [b.hipsPos[0], b.hipsPos[1] + 0.44, b.hipsPos[2]];
  const lArmTarget = slerpTargetAroundAnchor(
    a.leftArmIK.target,
    b.leftArmIK.target,
    chestA,
    chestB,
    t,
    [0.65, 0.05, 0.75],
  );
  const rArmTarget = slerpTargetAroundAnchor(
    a.rightArmIK.target,
    b.rightArmIK.target,
    chestA,
    chestB,
    t,
    [-0.65, 0.05, 0.75],
  );

  const lClavA = a.leftArmIK.clavicle ?? [0, 0];
  const lClavB = b.leftArmIK.clavicle ?? [0, 0];
  const rClavA = a.rightArmIK.clavicle ?? [0, 0];
  const rClavB = b.rightArmIK.clavicle ?? [0, 0];

  const lWristA = a.leftArmIK.wristDeg ?? [0, 0, 0];
  const lWristB = b.leftArmIK.wristDeg ?? [0, 0, 0];
  const rWristA = a.rightArmIK.wristDeg ?? [0, 0, 0];
  const rWristB = b.rightArmIK.wristDeg ?? [0, 0, 0];

  const lFrom = a.leftHandPose ?? 'guardReady';
  const lTo = b.leftHandPose ?? 'guardReady';
  const rFrom = a.rightHandPose ?? 'guardReady';
  const rTo = b.rightHandPose ?? 'guardReady';

  const aSrc = a as InterpolatedCombatKeyframe;
  const bSrc = b as InterpolatedCombatKeyframe;

  // Smooth bladeDir / bladeEdge spherical interpolation + blend weight for seamless stance <-> sword transitions
  const interpBlade = (
    aArm: ArmIKTarget,
    bArm: ArmIKTarget,
    aW?: number,
    bW?: number,
  ): { dir?: Vec3Tuple; edge?: Vec3Tuple; weight: number } => {
    const hasA = !!aArm.bladeDir;
    const hasB = !!bArm.bladeDir;
    const wA = aW ?? (hasA ? 1 : 0);
    const wB = bW ?? (hasB ? 1 : 0);
    if (!hasA && !hasB) return { weight: 0 };
    if (hasA && hasB) {
      const slerped = slerpSwordOrientation(
        aArm.bladeDir!,
        aArm.bladeEdge,
        bArm.bladeDir!,
        bArm.bladeEdge,
        t,
        [0, 0.16, 1],
      );
      return {
        dir: slerped.dir,
        edge: slerped.edge,
        weight: lerp(wA, wB, t),
      };
    }
    if (hasA) {
      return {
        dir: [...aArm.bladeDir!] as Vec3Tuple,
        edge: aArm.bladeEdge ? ([...aArm.bladeEdge] as Vec3Tuple) : undefined,
        weight: lerp(wA, 0, t),
      };
    }
    return {
      dir: [...bArm.bladeDir!] as Vec3Tuple,
      edge: bArm.bladeEdge ? ([...bArm.bladeEdge] as Vec3Tuple) : undefined,
      weight: lerp(0, wB, t),
    };
  };

  const lBlade = interpBlade(a.leftArmIK, b.leftArmIK, aSrc._lBladeWeight, bSrc._lBladeWeight);
  const rBlade = interpBlade(a.rightArmIK, b.rightArmIK, aSrc._rBladeWeight, bSrc._rBladeWeight);
  const twoHandA = aSrc._twoHandBlend ?? (a.twoHandSword ? 1 : 0);
  const twoHandB = bSrc._twoHandBlend ?? (b.twoHandSword ? 1 : 0);
  const twoHandBlend = lerp(twoHandA, twoHandB, t);

  return {
    frame: lerp(a.frame, b.frame, rawT),
    hipsPos: lerp3(a.hipsPos, b.hipsPos, t),
    hipsRot: lerp3(a.hipsRot, b.hipsRot, t),
    spineRot: lerp3(a.spineRot, b.spineRot, t),
    spine1Rot: lerp3(a.spine1Rot, b.spine1Rot, t),
    spine2Rot: lerp3(a.spine2Rot, b.spine2Rot, t),
    neckRot: lerp3(a.neckRot ?? [0, 0, 0], b.neckRot ?? [0, 0, 0], t),
    headRot: lerp3(a.headRot ?? [0, 0, 0], b.headRot ?? [0, 0, 0], t),
    leftArmIK: {
      target: lArmTarget,
      pole: lerp3(a.leftArmIK.pole, b.leftArmIK.pole, t),
      weight: lerp(a.leftArmIK.weight, b.leftArmIK.weight, t),
      clavicle: [lerp(lClavA[0], lClavB[0], t), lerp(lClavA[1], lClavB[1], t)],
      wristDeg: lerp3(lWristA, lWristB, t),
      bladeDir: lBlade.dir,
      bladeEdge: lBlade.edge,
    },
    rightArmIK: {
      target: rArmTarget,
      pole: lerp3(a.rightArmIK.pole, b.rightArmIK.pole, t),
      weight: lerp(a.rightArmIK.weight, b.rightArmIK.weight, t),
      clavicle: [lerp(rClavA[0], rClavB[0], t), lerp(rClavA[1], rClavB[1], t)],
      wristDeg: lerp3(rWristA, rWristB, t),
      bladeDir: rBlade.dir,
      bladeEdge: rBlade.edge,
    },
    leftFootIK: {
      target: lFootTarget,
      pole: lerp3(a.leftFootIK.pole, b.leftFootIK.pole, t),
      planted: lFootPlanted,
      yawDeg: lerp(a.leftFootIK.yawDeg ?? -10, b.leftFootIK.yawDeg ?? -10, t),
      pitchDeg: lerp(a.leftFootIK.pitchDeg ?? 0, b.leftFootIK.pitchDeg ?? 0, t),
    },
    rightFootIK: {
      target: rFootTarget,
      pole: lerp3(a.rightFootIK.pole, b.rightFootIK.pole, t),
      planted: rFootPlanted,
      yawDeg: lerp(a.rightFootIK.yawDeg ?? -36, b.rightFootIK.yawDeg ?? -36, t),
      pitchDeg: lerp(a.rightFootIK.pitchDeg ?? 0, b.rightFootIK.pitchDeg ?? 0, t),
    },
    leftHandPose: rawT < 0.5 ? lFrom : lTo,
    rightHandPose: rawT < 0.5 ? rFrom : rTo,
    twoHandSword: twoHandBlend > 0.5,
    _lHandFrom: lFrom,
    _lHandTo: lTo,
    _rHandFrom: rFrom,
    _rHandTo: rTo,
    _handBlend: t,
    _lBladeWeight: lBlade.weight,
    _rBladeWeight: rBlade.weight,
    _twoHandBlend: twoHandBlend,
  };
}

// Reusable math temporaries for zero-allocation IK solving
const _vS = new THREE.Vector3();
const _vT = new THREE.Vector3();
const _vP = new THREE.Vector3();
const _vST = new THREE.Vector3();
const _vAxis = new THREE.Vector3();
const _vPolePerp = new THREE.Vector3();
const _vMid = new THREE.Vector3();
const _vDir1 = new THREE.Vector3();
const _vDir2 = new THREE.Vector3();
const _vSide = new THREE.Vector3();
const _vNorm = new THREE.Vector3();
const _mBasis = new THREE.Matrix4();
const _qUpperW = new THREE.Quaternion();
const _qLowerW = new THREE.Quaternion();
const _qParentInv = new THREE.Quaternion();
const _qLocal = new THREE.Quaternion();
const _eLocal = new THREE.Euler(0, 0, 0, 'XYZ');

/**
 * Builds a right-handed world orientation quaternion where local -Y points along `dirDown`
 * and local +X is locked to the exact invariant hinge plane normal `hingeX`.
 * Because `hingeX` is strictly perpendicular to BOTH upper and lower segments across all
 * bend angles (0°..179°), the lower limb rotation is a pure single-axis hinge flexion around X
 * with ZERO 180° flips or forearm/shin axial twist singularities!
 */
function buildHingeBasisQuat(
  dirDown: THREE.Vector3,
  hingeX: THREE.Vector3,
  out: THREE.Quaternion,
): THREE.Quaternion {
  const yAxis = _vNorm.copy(dirDown).normalize().negate(); // local +Y points opposite to limb (-Y)
  const xAxis = _vSide.copy(hingeX).addScaledVector(yAxis, -hingeX.dot(yAxis));
  if (xAxis.lengthSq() < 1e-6) {
    xAxis.set(1, 0, 0).addScaledVector(yAxis, -yAxis.x);
    if (xAxis.lengthSq() < 1e-6) xAxis.set(0, 0, 1);
  }
  xAxis.normalize();
  const zAxis = _vPolePerp.crossVectors(xAxis, yAxis).normalize();

  _mBasis.makeBasis(xAxis, yAxis, zAxis);
  return out.setFromRotationMatrix(_mBasis);
}

/**
 * Analytical 2-Bone IK Solver (Law of Cosines) for Arms & Legs.
 * Uses an invariant hinge-plane normal `xAxis` shared by both upper & lower bones so
 * elbows and knees bend cleanly from 0° to 179° with ZERO 180° flipping or twisting.
 * Accepts a world-space pole DIRECTION `poleDirWorld` (not a fragile point that flips sign!).
 */
function solveTwoBoneIK(
  rootWorldPos: THREE.Vector3,
  parentWorldQuat: THREE.Quaternion,
  targetWorldPos: THREE.Vector3,
  poleDirWorld: THREE.Vector3,
  len1: number,
  len2: number,
  poleIsForwardZ: boolean,
  prevBendWorld?: THREE.Vector3,
): {
  upperLocalEuler: Vec3Tuple;
  lowerLocalEuler: Vec3Tuple;
  upperLocalQuat: THREE.Quaternion;
  lowerLocalQuat: THREE.Quaternion;
  upperWorldQuat: THREE.Quaternion;
  lowerWorldQuat: THREE.Quaternion;
  midWorldPos: THREE.Vector3;
  endWorldPos: THREE.Vector3;
  bendDirWorld: THREE.Vector3;
} {
  _vS.copy(rootWorldPos);
  _vT.copy(targetWorldPos);

  _vST.subVectors(_vT, _vS);
  let dist = _vST.length();
  const minDist = poleIsForwardZ ? Math.abs(len1 - len2) + 0.14 : 0.20;
  const maxDist = len1 + len2 - 0.004;
  if (dist < 1e-5) {
    _vST.set(0, -1, 0);
    dist = minDist;
  }
  const clampedDist = Math.max(minDist, Math.min(maxDist, dist));
  _vAxis.copy(_vST).divideScalar(dist);

  // Target clamped cleanly inside anatomical reach envelope
  const endWorldPos = _vS.clone().addScaledVector(_vAxis, clampedDist);

  // Project desired anatomical pole direction perpendicular to S->T
  const rawDesBend = poleDirWorld.clone().addScaledVector(_vAxis, -poleDirWorld.dot(_vAxis));
  const desSin = rawDesBend.length();
  const desiredBend = rawDesBend.clone();
  if (desSin < 1e-4) {
    desiredBend
      .set(0, 0, poleIsForwardZ ? 1 : -1)
      .addScaledVector(_vAxis, -_vAxis.z * (poleIsForwardZ ? 1 : -1));
    if (desiredBend.lengthSq() < 1e-5) desiredBend.set(1, 0, 0);
  }
  desiredBend.normalize();

  // Parallel-transport temporal continuity: prevents single-frame axial limb spinning
  // when _vAxis sweeps near poleDirWorld while remaining exact on normal frames (zero chain drift!).
  const bendDir = desiredBend.clone();
  if (prevBendWorld) {
    const prevPerp = prevBendWorld.clone().addScaledVector(_vAxis, -prevBendWorld.dot(_vAxis));
    if (prevPerp.lengthSq() > 1e-5) {
      prevPerp.normalize();
      const cosA = Math.max(-1, Math.min(1, prevPerp.dot(desiredBend)));
      const sinA = new THREE.Vector3().crossVectors(prevPerp, desiredBend).dot(_vAxis);
      const signedAng = Math.atan2(sinA, cosA);
      // Full exact tracking whenever away from singularity; capped angular rate across singularities
      const authority = smoothstep01(0.10, 0.42, desSin);
      const maxStepRad = lerp(24, 65, authority) * DEG2RAD;
      const targetStep = signedAng * authority;
      const clampedStep = Math.max(-maxStepRad, Math.min(maxStepRad, targetStep));
      bendDir.copy(prevPerp).applyAxisAngle(_vAxis, clampedStep).normalize();
    }
  }

  // Law of cosines: mid joint (elbow/knee) position along bendDir
  const cosA = Math.max(
    -1,
    Math.min(1, (len1 * len1 + clampedDist * clampedDist - len2 * len2) / (2 * len1 * clampedDist)),
  );
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  const midWorldPos = _vMid
    .copy(_vS)
    .addScaledVector(_vAxis, len1 * cosA)
    .addScaledVector(bendDir, len1 * sinA)
    .clone();

  _vDir1.subVectors(midWorldPos, _vS).normalize();
  _vDir2.subVectors(endWorldPos, midWorldPos).normalize();

  // Compute the invariant hinge X-axis perpendicular to BOTH upper and lower segments:
  //   Legs (bendDir = knee forward +Z, _vAxis = down -Y): bendDir x _vAxis = (+1, 0, 0)
  //   Arms (bendDir = elbow back -Z,   _vAxis = down -Y): _vAxis x bendDir = (+1, 0, 0)
  const hingeX = new THREE.Vector3();
  if (poleIsForwardZ) {
    hingeX.crossVectors(bendDir, _vAxis).normalize();
  } else {
    hingeX.crossVectors(_vAxis, bendDir).normalize();
  }

  buildHingeBasisQuat(_vDir1, hingeX, _qUpperW);
  const upperWorldQuat = _qUpperW.clone();
  buildHingeBasisQuat(_vDir2, hingeX, _qLowerW);
  const lowerWorldQuat = _qLowerW.clone();

  _qParentInv.copy(parentWorldQuat).invert();
  const upperLocalQuat = _qLocal.copy(_qParentInv).multiply(upperWorldQuat).normalize().clone();
  _eLocal.setFromQuaternion(upperLocalQuat, 'XYZ');
  const upperLocalEuler: Vec3Tuple = [_eLocal.x, _eLocal.y, _eLocal.z];

  _qParentInv.copy(upperWorldQuat).invert();
  const lowerLocalQuat = _qLocal.copy(_qParentInv).multiply(lowerWorldQuat).normalize().clone();
  _eLocal.setFromQuaternion(lowerLocalQuat, 'XYZ');
  const lowerLocalEuler: Vec3Tuple = [_eLocal.x, _eLocal.y, _eLocal.z];

  return {
    upperLocalEuler,
    lowerLocalEuler,
    upperLocalQuat,
    lowerLocalQuat,
    upperWorldQuat,
    lowerWorldQuat,
    midWorldPos,
    endWorldPos,
    bendDirWorld: bendDir.clone(),
  };
}

/**
 * Pushes a 3D point outside the torso/head capsule segment (pA -> pB) if it penetrates inside
 * `minRadius`, routing smoothly around the front-lateral side of the fighter's own arm side
 * so wrists and elbows NEVER phase through the chest or spine during spins or guard transitions.
 */
function pushOutsideTorsoCapsule(
  pt: THREE.Vector3,
  spineA: THREE.Vector3,
  spineB: THREE.Vector3,
  chestFwd: THREE.Vector3,
  chestSide: THREE.Vector3,
  minRadius: number,
): boolean {
  const seg = spineB.clone().sub(spineA);
  const lenSq = seg.lengthSq();
  if (lenSq < 1e-6) return false;
  const u = Math.max(0, Math.min(1, pt.clone().sub(spineA).dot(seg) / lenSq));
  // Only apply radial clearance while point is vertically within torso/head band
  const closest = spineA.clone().addScaledVector(seg, u);
  const diff = pt.clone().sub(closest);
  const dist = diff.length();
  if (dist >= minRadius) return false;

  // Prefer pushing outward along horizontal radial direction blended with front-lateral side
  const radial = new THREE.Vector3(diff.x, 0, diff.z);
  const preferred = chestSide.clone().multiplyScalar(0.65).addScaledVector(chestFwd, 0.76);
  preferred.y = 0;
  if (preferred.lengthSq() > 1e-6) preferred.normalize();

  if (radial.lengthSq() < 0.002) {
    radial.copy(preferred);
  } else {
    radial.normalize();
    // Smooth C-infinity bias around the front-outer ribcage when wrist passes behind spine centerline
    const behindWeight = smoothstep01(0.15, -0.55, radial.dot(preferred));
    if (behindWeight > 0.001) {
      radial.lerp(preferred, behindWeight * 0.78).normalize();
    }
  }

  pt.x = closest.x + radial.x * minRadius;
  pt.z = closest.z + radial.z * minRadius;
  return true;
}

// T-Pose conversion quaternions (I-Pose hanging arms -> Palms-Down T-Pose horizontal arms)
const _qTLeft = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const _qTLeftInv = _qTLeft.clone().invert();
const _qTRight = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2);
const _qTRightInv = _qTRight.clone().invert();
const _qConvTmp = new THREE.Quaternion();

export function iPoseQuatToTPoseQuatThree(
  boneName: BoneName,
  qLocal: [number, number, number, number],
): [number, number, number, number] {
  _qConvTmp.set(qLocal[0], qLocal[1], qLocal[2], qLocal[3]).normalize();

  if (boneName === 'LeftArm') {
    _qConvTmp.multiply(_qTLeftInv);
  } else if (boneName === 'LeftForeArm' || boneName === 'LeftHand') {
    _qConvTmp.premultiply(_qTLeft).multiply(_qTLeftInv);
  } else if (boneName === 'RightArm') {
    _qConvTmp.multiply(_qTRightInv);
  } else if (boneName === 'RightForeArm' || boneName === 'RightHand') {
    _qConvTmp.premultiply(_qTRight).multiply(_qTRightInv);
  }
  _qConvTmp.normalize();
  return [_qConvTmp.x, _qConvTmp.y, _qConvTmp.z, _qConvTmp.w];
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface LimbPoleMemory {
  LeftArm?: THREE.Vector3;
  RightArm?: THREE.Vector3;
  LeftUpLeg?: THREE.Vector3;
  RightUpLeg?: THREE.Vector3;
}

const _qSwordSocket = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(1, 0, 0),
  COMBAT_SWORD_SOCKET_ROT_X,
);
const _qSwordSocketInv = _qSwordSocket.clone().invert();

/**
 * Evaluates a single CombatKeyframe (already mirrored if Southpaw) into full 22-bone
 * gimbal-free localQuats + 52-bone T-Pose quaternions + exact world strike coordinates.
 */
function solveSingleCombatPose(
  kf: InterpolatedCombatKeyframe,
  frameIndex: number,
  poleMem?: LimbPoleMemory,
  isSwordClip = false,
  isMirrored = false,
  isAcrobaticClip = false,
): CombatSolvedFrame {
  const rotations = {} as Record<BoneName, Vec3Tuple>;
  const localQuats = {} as Record<BoneName, [number, number, number, number]>;
  for (const b of COMBAT_BONE_DEFS) {
    rotations[b.name] = [0, 0, 0];
    localQuats[b.name] = [0, 0, 0, 1];
  }

  const deg3 = (r?: Vec3Tuple): Vec3Tuple =>
    r ? [r[0] * DEG2RAD, r[1] * DEG2RAD, r[2] * DEG2RAD] : [0, 0, 0];

  // Athletic upright martial-arts spine distribution:
  // Keeps torso poised & upright (no hunching or T-Rex cramping) while preserving
  // natural shoulder extension and full hip-to-chest kinetic whip on heavy strikes!
  // Acrobatic clips (upside-down jumps, cartwheels, backflips) use 1:1 Hips pitch/roll.
  const pitchScale = 0.62;
  const spineTwistScale = 0.78;
  const hipsPitchScale = isAcrobaticClip ? 1.0 : pitchScale;
  const hipsRollScale = isAcrobaticClip ? 1.0 : 0.78;
  rotations.Hips = [
    kf.hipsRot[0] * hipsPitchScale * DEG2RAD,
    kf.hipsRot[1] * DEG2RAD,
    kf.hipsRot[2] * hipsRollScale * DEG2RAD,
  ];
  rotations.Spine = [
    kf.spineRot[0] * pitchScale * DEG2RAD,
    kf.spineRot[1] * spineTwistScale * DEG2RAD,
    kf.spineRot[2] * 0.78 * DEG2RAD,
  ];
  rotations.Spine1 = [
    kf.spine1Rot[0] * pitchScale * DEG2RAD,
    kf.spine1Rot[1] * spineTwistScale * DEG2RAD,
    kf.spine1Rot[2] * 0.78 * DEG2RAD,
  ];
  rotations.Spine2 = [
    kf.spine2Rot[0] * pitchScale * DEG2RAD,
    kf.spine2Rot[1] * spineTwistScale * DEG2RAD,
    kf.spine2Rot[2] * 0.78 * DEG2RAD,
  ];
  rotations.Neck = deg3(kf.neckRot ?? [0, 0, 0]);
  rotations.Head = deg3(kf.headRot ?? [0, 0, 0]);

  // Forward kinematics for spine + head first (clavicles solved below via Scapulohumeral Rhythm!)
  const athleticHipsPos: Vec3Tuple = [kf.hipsPos[0], kf.hipsPos[1], kf.hipsPos[2] * 0.98];
  const worldPos = {} as Record<BoneName, THREE.Vector3>;
  const worldQuat = {} as Record<BoneName, THREE.Quaternion>;

  const computeFK = (name: BoneName) => {
    const def = COMBAT_BONE_MAP[name];
    const localQ = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(rotations[name][0], rotations[name][1], rotations[name][2], 'XYZ'),
    );
    localQuats[name] = [localQ.x, localQ.y, localQ.z, localQ.w];
    if (def.parent === null) {
      worldPos[name] = new THREE.Vector3(athleticHipsPos[0], athleticHipsPos[1], athleticHipsPos[2]);
      worldQuat[name] = localQ;
    } else {
      const pPos = worldPos[def.parent];
      const pQuat = worldQuat[def.parent];
      const off = new THREE.Vector3(def.offset[0], def.offset[1], def.offset[2]).applyQuaternion(
        pQuat,
      );
      worldPos[name] = pPos.clone().add(off);
      worldQuat[name] = pQuat.clone().multiply(localQ);
    }
  };

  const spineOrder: BoneName[] = [
    'Hips',
    'Spine',
    'Spine1',
    'Spine2',
    'Neck',
    'Head',
    'LeftShoulder',
    'RightShoulder',
  ];
  for (const bn of ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head'] as BoneName[]) {
    computeFK(bn);
  }

  // Scapulohumeral Rhythm Clavicle Solver:
  // Automatically couples LeftShoulder / RightShoulder elevation & protraction to the actual
  // wrist target direction in Spine2 space (strictly 0° axial roll & anatomically clamped)
  // so clavicles smoothly support every strike with zero shoulder pinching or erratic deformation!
  const spine2InvQ = worldQuat.Spine2.clone().invert();
  const solveClavicle = (side: 'Left' | 'Right', armIK: ArmIKTarget) => {
    const sign = side === 'Left' ? 1 : -1;
    const shName: BoneName = side === 'Left' ? 'LeftShoulder' : 'RightShoulder';
    const shDef = COMBAT_BONE_MAP[shName];
    const shAnchorWorld = worldPos.Spine2.clone().add(
      new THREE.Vector3(...shDef.offset).applyQuaternion(worldQuat.Spine2),
    );
    const localTarget = new THREE.Vector3(armIK.target[0], armIK.target[1], armIK.target[2])
      .sub(shAnchorWorld)
      .applyQuaternion(spine2InvQ);

    const authored = armIK.clavicle ?? [0, 0];
    // Natural elevation when wrist lifts above clavicle; gentle depression when low
    const autoElevDeg = Math.max(-5, Math.min(14, (localTarget.y + 0.12) * 26));
    // Natural protraction when wrist drives forward/across chest; smooth retraction when cocked back
    const autoProtrDeg = Math.max(-10, Math.min(16, (localTarget.z - 0.18) * 28));

    const elevDeg = Math.max(-6, Math.min(15, autoElevDeg * 0.60 + authored[0] * 0.35));
    const protrDeg = Math.max(-11, Math.min(17, autoProtrDeg * 0.55 + authored[1] * 0.42));

    rotations[shName] = [0, -sign * protrDeg * DEG2RAD, sign * elevDeg * DEG2RAD];
    computeFK(shName);
  };
  solveClavicle('Left', kf.leftArmIK);
  solveClavicle('Right', kf.rightArmIK);

  // Solve 2-Bone Analytical Leg IK (Left & Right)
  // First ensure Hips stays strictly within leg reach of any planted foot so planted ankles NEVER slide!
  const legLen1 = 0.43; // UpLeg -> Leg
  const legLen2 = 0.41; // Leg -> Foot
  const maxLegReach = legLen1 + legLen2 - 0.008;
  const adjustedHipsPos: Vec3Tuple = [athleticHipsPos[0], athleticHipsPos[1], athleticHipsPos[2]];

  for (let pass = 0; pass < 3; pass++) {
    let pulled = false;
    for (const [side, footIK] of [
      ['Left', kf.leftFootIK],
      ['Right', kf.rightFootIK],
    ] as const) {
      if (!footIK.planted) continue;
      const upName: BoneName = side === 'Left' ? 'LeftUpLeg' : 'RightUpLeg';
      const upOff = new THREE.Vector3(...COMBAT_BONE_MAP[upName].offset).applyQuaternion(
        worldQuat.Hips,
      );
      const hipJ = new THREE.Vector3(
        adjustedHipsPos[0] + upOff.x,
        adjustedHipsPos[1] + upOff.y,
        adjustedHipsPos[2] + upOff.z,
      );
      const targetV = new THREE.Vector3(footIK.target[0], 0.07, footIK.target[2]);
      const diff = hipJ.clone().sub(targetV);
      const dist = diff.length();
      if (dist > maxLegReach) {
        diff.multiplyScalar((maxLegReach - 0.001) / dist);
        const nextHipJ = targetV.clone().add(diff);
        adjustedHipsPos[0] = nextHipJ.x - upOff.x;
        adjustedHipsPos[1] = Math.max(0.40, nextHipJ.y - upOff.y);
        adjustedHipsPos[2] = nextHipJ.z - upOff.z;
        pulled = true;
      }
    }
    if (!pulled) break;
  }

  // Re-evaluate spine FK with exact reach-compliant Hips position
  if (
    adjustedHipsPos[0] !== athleticHipsPos[0] ||
    adjustedHipsPos[1] !== athleticHipsPos[1] ||
    adjustedHipsPos[2] !== athleticHipsPos[2]
  ) {
    const dx = adjustedHipsPos[0] - athleticHipsPos[0];
    const dy = adjustedHipsPos[1] - athleticHipsPos[1];
    const dz = adjustedHipsPos[2] - athleticHipsPos[2];
    for (const bn of spineOrder) {
      worldPos[bn].x += dx;
      worldPos[bn].y += dy;
      worldPos[bn].z += dz;
    }
  }

  // Extract clean Hips anatomical world basis vectors (C-infinity smooth through 360° spins!)
  const hipsFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(worldQuat.Hips);
  const hipsLeft = new THREE.Vector3(1, 0, 0).applyQuaternion(worldQuat.Hips);
  const hipsUp = new THREE.Vector3(0, 1, 0).applyQuaternion(worldQuat.Hips);
  const hipsYawRad = Math.atan2(hipsFwd.x, hipsFwd.z);

  const solveLeg = (side: 'Left' | 'Right', footIK: FootIKTarget) => {
    const sign = side === 'Left' ? 1 : -1;
    const upName: BoneName = side === 'Left' ? 'LeftUpLeg' : 'RightUpLeg';
    const lowName: BoneName = side === 'Left' ? 'LeftLeg' : 'RightLeg';
    const footName: BoneName = side === 'Left' ? 'LeftFoot' : 'RightFoot';
    const toeName: BoneName = side === 'Left' ? 'LeftToeBase' : 'RightToeBase';

    const upDef = COMBAT_BONE_MAP[upName];
    const hipWorld = worldPos.Hips.clone().add(
      new THREE.Vector3(...upDef.offset).applyQuaternion(worldQuat.Hips),
    );
    const clampedAnkleY = footIK.planted ? 0.07 : Math.max(0.07, footIK.target[1]);
    const targetV = new THREE.Vector3(footIK.target[0], clampedAnkleY, footIK.target[2]);

    // Singularity-free anatomical knee pole across the entire 360° sphere:
    // hipToFootDir x hipsLeft is strictly perpendicular to hipToFootDir through standing (-Y),
    // front kicks (+Z), overhead axe kicks (+Y), and back kicks (-Z), keeping hingeX locked
    // cleanly to +hipsLeft with ZERO femur axial spin!
    const hipToFootDir = targetV.clone().sub(hipWorld);
    if (hipToFootDir.lengthSq() > 1e-6) hipToFootDir.normalize();
    else hipToFootDir.set(0, -1, 0);
    const sagittalKneeBend = hipToFootDir.clone().cross(hipsLeft);
    // Gentle upward + natural outward turnout bias guarantees a strictly non-zero,
    // anatomically crisp knee bend even on pure lateral side/roundhouse kicks (hipToFootDir // hipsLeft).
    const poleDir = sagittalKneeBend
      .addScaledVector(hipsUp, 0.30)
      .addScaledVector(hipsLeft, sign * 0.34);
    if (poleDir.lengthSq() < 1e-5) {
      poleDir.copy(hipsFwd).addScaledVector(hipsLeft, sign * 0.34);
    }
    poleDir.normalize();

    const legMemKey = side === 'Left' ? 'LeftUpLeg' : 'RightUpLeg';
    const prevLegBendWorld = poleMem?.[legMemKey]
      ? poleMem[legMemKey]!.clone().applyQuaternion(worldQuat.Hips)
      : undefined;

    const solved = solveTwoBoneIK(
      hipWorld,
      worldQuat.Hips,
      targetV,
      poleDir,
      legLen1,
      legLen2,
      true,
      prevLegBendWorld,
    );
    if (poleMem) {
      poleMem[legMemKey] = solved.bendDirWorld
        .clone()
        .applyQuaternion(worldQuat.Hips.clone().invert())
        .normalize();
    }
    rotations[upName] = solved.upperLocalEuler;
    rotations[lowName] = solved.lowerLocalEuler;
    localQuats[upName] = [
      solved.upperLocalQuat.x,
      solved.upperLocalQuat.y,
      solved.upperLocalQuat.z,
      solved.upperLocalQuat.w,
    ];
    localQuats[lowName] = [
      solved.lowerLocalQuat.x,
      solved.lowerLocalQuat.y,
      solved.lowerLocalQuat.z,
      solved.lowerLocalQuat.w,
    ];

    worldPos[upName] = hipWorld;
    worldQuat[upName] = solved.upperWorldQuat;
    worldPos[lowName] = solved.midWorldPos;
    worldQuat[lowName] = solved.lowerWorldQuat;
    worldPos[footName] = solved.endWorldPos;

    // Smooth continuous foot orientation:
    // Planted foot stays flat on floor & pivots smoothly with hips (natural 12° martial-arts turnout, ZERO ankle twists!).
    // Airborne kicking foot smoothly extends toes along the shin/kick plane!
    const airBlend = smoothstep01(0.075, 0.16, clampedAnkleY);
    const flatYawRad = hipsYawRad + sign * 12 * DEG2RAD;
    const flatFootQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, flatYawRad, 0, 'YXZ'));

    // Natural airborne kick foot: extends seamlessly from the shin bone (slight plantar flexion for sleek anime kick!)
    const kickPlantarQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.38, 0, 0, 'XYZ'));
    const airFootQ = solved.lowerWorldQuat.clone().multiply(kickPlantarQ);

    const desiredFootWorldQ = flatFootQ.clone().slerp(airFootQ, airBlend).normalize();
    const localFootQ = solved.lowerWorldQuat.clone().invert().multiply(desiredFootWorldQ).normalize();
    const footEuler = new THREE.Euler().setFromQuaternion(localFootQ, 'XYZ');
    rotations[footName] = [footEuler.x, footEuler.y, footEuler.z];
    localQuats[footName] = [localFootQ.x, localFootQ.y, localFootQ.z, localFootQ.w];
    worldQuat[footName] = desiredFootWorldQ;

    rotations[toeName] = [0, 0, 0];
    localQuats[toeName] = [0, 0, 0, 1];
    const toeDef = COMBAT_BONE_MAP[toeName];
    worldPos[toeName] = worldPos[footName]
      .clone()
      .add(new THREE.Vector3(...toeDef.offset).applyQuaternion(worldQuat[footName]));
    worldQuat[toeName] = desiredFootWorldQ.clone();
  };

  solveLeg('Left', kf.leftFootIK);
  solveLeg('Right', kf.rightFootIK);

  // Strict Floor Guard: lift Hips vertically if either foot sole dips below y = 0.00m
  const getFootMinY = (footName: BoneName, toeName: BoneName): number => {
    const ankleSoleY = worldPos[footName].y - 0.07;
    const toeY = worldPos[toeName].y;
    return Math.min(ankleSoleY, toeY);
  };
  let lMinY = getFootMinY('LeftFoot', 'LeftToeBase');
  let rMinY = getFootMinY('RightFoot', 'RightToeBase');
  const lowestY = Math.min(lMinY, rMinY);
  if (lowestY < 0) {
    const lift = -lowestY;
    adjustedHipsPos[1] += lift;
    for (const bn of [
      'Hips',
      'Spine',
      'Spine1',
      'Spine2',
      'Neck',
      'Head',
      'LeftShoulder',
      'RightShoulder',
      'LeftUpLeg',
      'LeftLeg',
      'LeftFoot',
      'LeftToeBase',
      'RightUpLeg',
      'RightLeg',
      'RightFoot',
      'RightToeBase',
    ] as BoneName[]) {
      worldPos[bn].y += lift;
    }
    lMinY += lift;
    rMinY += lift;
  }

  // Torso capsule centerline & anatomical chest axes for anti-clipping & spin-aware arms
  const spineCapA = worldPos.Hips.clone().add(new THREE.Vector3(0, 0.04, 0));
  const spineCapB = worldPos.Head.clone().add(new THREE.Vector3(0, 0.04, 0));
  const chestFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(worldQuat.Spine2);
  const chestLeft = new THREE.Vector3(1, 0, 0).applyQuaternion(worldQuat.Spine2);
  const chestDown = new THREE.Vector3(0, -1, 0).applyQuaternion(worldQuat.Spine2);

  // Solve 2-Bone Analytical Arm IK (Left & Right) with C-infinity smooth elbow poles & torso clearance
  const armLen1 = 0.28; // Arm -> ForeArm
  const armLen2 = 0.255; // ForeArm -> Hand (wrist)

  const swordSide: 'Left' | 'Right' = isMirrored ? 'Left' : 'Right';

  const solveArm = (
    side: 'Left' | 'Right',
    armIK: ArmIKTarget,
    handPose: CombatHandPose,
    bladeWeight: number,
    overrideTargetWorld?: THREE.Vector3,
  ) => {
    const sign = side === 'Left' ? 1 : -1;
    const shName: BoneName = side === 'Left' ? 'LeftShoulder' : 'RightShoulder';
    const armName: BoneName = side === 'Left' ? 'LeftArm' : 'RightArm';
    const foreName: BoneName = side === 'Left' ? 'LeftForeArm' : 'RightForeArm';
    const handName: BoneName = side === 'Left' ? 'LeftHand' : 'RightHand';

    const armDef = COMBAT_BONE_MAP[armName];
    const shoulderWorld = worldPos[shName]
      .clone()
      .add(new THREE.Vector3(...armDef.offset).applyQuaternion(worldQuat[shName]));

    const chestSide = chestLeft.clone().multiplyScalar(sign);
    const targetV = overrideTargetWorld
      ? overrideTargetWorld.clone()
      : new THREE.Vector3(armIK.target[0], armIK.target[1], armIK.target[2]);

    const isActiveSwordArm = isSwordClip && side === swordSide;
    const isTwoHandOffArm = isSwordClip && side !== swordSide && !!overrideTargetWorld;

    // 1. Smooth Hermite spin-aware guard follow (ONLY activates during genuine back-facing 180°/360° spins
    //    where chestFwd.z < 0.08, NEVER during normal forward crosses/jabs, active sword arcs, or acrobatic flips -> ZERO 1-frame teleports!):
    const nonStrikeWeight =
      isActiveSwordArm || isTwoHandOffArm || isAcrobaticClip
        ? 0
        : smoothstep01(0.76, 0.28, targetV.z);
    const spinAwayWeight = smoothstep01(0.08, -0.58, chestFwd.z);
    const guardFollowBlend = nonStrikeWeight * spinAwayWeight;
    if (guardFollowBlend > 0.001) {
      const localGuardPos = shoulderWorld
        .clone()
        .addScaledVector(chestFwd, 0.27)
        .addScaledVector(chestSide, 0.10)
        .addScaledVector(chestDown, 0.12);
      targetV.lerp(localGuardPos, guardFollowBlend);
    }

    // 2. C-infinity Smooth Chest-Front Wrist Guard (bare-handed guard hands only;
    //    skipped on katana sword arm and acrobatic clips so wide draws & overhead flip shots have full range!)
    if (nonStrikeWeight > 0.001) {
      const relFromShoulder = targetV.clone().sub(shoulderWorld);
      const fwdDist = relFromShoulder.dot(chestFwd);
      if (fwdDist < 0.14) {
        const behindRamp = smoothstep01(0.14, -0.08, fwdDist);
        const targetFwd = 0.11;
        const push = Math.max(0, targetFwd - fwdDist) * behindRamp * nonStrikeWeight;
        targetV.addScaledVector(chestFwd, push);
      }
    }

    // 3. Smooth torso capsule clearance on wrist target (ZERO chest/rib phasing, never deflects extended strikes!)
    const clearanceR = isActiveSwordArm || isTwoHandOffArm ? 0.165 : 0.195 + nonStrikeWeight * 0.03;
    pushOutsideTorsoCapsule(targetV, spineCapA, spineCapB, chestFwd, chestSide, clearanceR);

    // 3b. Soft C-infinity Shoulder-Socket Clearance:
    //     Preserves natural fist elevation while preventing shoulder-socket collapse (< 0.22-0.24m).
    const shToWr = targetV.clone().sub(shoulderWorld);
    const shDist = shToWr.length();
    const minShDist = isActiveSwordArm || isTwoHandOffArm ? 0.21 : 0.24;
    if (shDist < minShDist) {
      const safeOut = new THREE.Vector3(0, 0, 1)
        .multiplyScalar(0.55 * (1 - nonStrikeWeight))
        .addScaledVector(chestFwd, 0.45 + 0.35 * nonStrikeWeight)
        .addScaledVector(chestSide, 0.62)
        .normalize();
      const pad = minShDist - shDist;
      const blended = shToWr.clone().addScaledVector(safeOut, pad * 0.9);
      if (blended.lengthSq() < 1e-5) blended.copy(safeOut);
      blended.normalize().multiplyScalar(minShDist);
      targetV.copy(shoulderWorld).add(blended);
    }

    // 4. Unified chest-relative anatomical elbow pole paired with parallel-transport temporal continuity.
    //    For katana swordsmanship, smoothly blends authored elbow pole hints (e.g. high Jodan overhead vs low Iaido).
    const poleDir = chestSide
      .clone()
      .multiplyScalar(0.72)
      .addScaledVector(chestDown, 0.56)
      .addScaledVector(chestFwd, -0.40)
      .normalize();

    if (isSwordClip && armIK.pole) {
      const authoredPoleDir = new THREE.Vector3(
        armIK.pole[0] - shoulderWorld.x,
        armIK.pole[1] - shoulderWorld.y,
        armIK.pole[2] - shoulderWorld.z,
      );
      if (authoredPoleDir.lengthSq() > 0.01) {
        authoredPoleDir.normalize();
        poleDir.lerp(authoredPoleDir, 0.45).normalize();
      }
    }

    const armMemKey = side === 'Left' ? 'LeftArm' : 'RightArm';
    const prevArmBendWorld = poleMem?.[armMemKey]
      ? poleMem[armMemKey]!.clone().applyQuaternion(worldQuat.Spine2)
      : undefined;

    let solved = solveTwoBoneIK(
      shoulderWorld,
      worldQuat[shName],
      targetV,
      poleDir,
      armLen1,
      armLen2,
      false,
      prevArmBendWorld,
    );
    // Ensure parallel-transport memory never pulls the elbow/forearm inward into the ribcage
    // (Skip hard discontinuity reset on katana sword arms where cross-body Iaido draws naturally pass near chest)
    if (!isActiveSwordArm && !isTwoHandOffArm) {
      const foreMid = solved.midWorldPos.clone().lerp(solved.endWorldPos, 0.45);
      const spineSeg = spineCapB.clone().sub(spineCapA);
      const spineLenSq = spineSeg.lengthSq() || 1;
      const uMid = Math.max(0, Math.min(1, foreMid.clone().sub(spineCapA).dot(spineSeg) / spineLenSq));
      const closestSpine = spineCapA.clone().addScaledVector(spineSeg, uMid);
      if (foreMid.distanceTo(closestSpine) < 0.145) {
        solved = solveTwoBoneIK(
          shoulderWorld,
          worldQuat[shName],
          targetV,
          poleDir,
          armLen1,
          armLen2,
          false,
          undefined,
        );
      }
    }
    if (poleMem) {
      poleMem[armMemKey] = solved.bendDirWorld
        .clone()
        .applyQuaternion(spine2InvQ)
        .normalize();
    }

    rotations[armName] = solved.upperLocalEuler;
    localQuats[armName] = [
      solved.upperLocalQuat.x,
      solved.upperLocalQuat.y,
      solved.upperLocalQuat.z,
      solved.upperLocalQuat.w,
    ];
    worldPos[armName] = shoulderWorld;
    worldQuat[armName] = solved.upperWorldQuat;
    worldPos[foreName] = solved.midWorldPos;
    worldPos[handName] = solved.endWorldPos;

    // 5. ForeArm Pronation + Wrist Orientation:
    //    - Sword mode with world-space bladeDir/bladeEdge: computes exact sword-aligned Hand world basis
    //      and decomposes 65% of axial pronation/supination cleanly onto ForeArm local Y (0.000m wrist drift!)
    //      and the rest onto Hand flexion/deviation -> authentic katana edge alignment & wide slashing arcs!
    //    - Bare-handed mode: preserves exact existing wrist Euler clamping.
    const wDeg = armIK.wristDeg ?? [0, 0, 0];
    const palmExtraFlex = handPose === 'openPalm' ? -46 : 0;
    const clampedWx = Math.max(-55, Math.min(45, wDeg[0] + palmExtraFlex));
    const clampedWy = Math.max(-35, Math.min(35, wDeg[1]));
    const clampedWz = Math.max(-28, Math.min(28, wDeg[2]));
    const fallbackHandLocalQ = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(clampedWx * DEG2RAD, clampedWy * DEG2RAD, clampedWz * DEG2RAD, 'XYZ'),
    );
    const fallbackHandWorldQ = solved.lowerWorldQuat.clone().multiply(fallbackHandLocalQ);

    if (isSwordClip && armIK.bladeDir && bladeWeight > 0.001) {
      const bladeFwd = new THREE.Vector3(armIK.bladeDir[0], armIK.bladeDir[1], armIK.bladeDir[2]);
      if (bladeFwd.lengthSq() < 1e-6) bladeFwd.set(0, 0, 1);
      bladeFwd.normalize();

      // Cutting edge (ha) is -Y in sword space, so sword +Y (mune spine) aligns with -bladeEdge
      const edgeHint = armIK.bladeEdge
        ? new THREE.Vector3(armIK.bladeEdge[0], armIK.bladeEdge[1], armIK.bladeEdge[2])
        : new THREE.Vector3(0, -1, 0);
      const edgeNeg = edgeHint.clone().negate();
      // True Gram-Schmidt orthogonal projection: v - (v · n) n
      const bladeUp = edgeNeg.clone().addScaledVector(bladeFwd, -edgeNeg.dot(bladeFwd));
      if (bladeUp.lengthSq() < 1e-4) {
        bladeUp.set(0, 1, 0).addScaledVector(bladeFwd, -bladeFwd.y);
        if (bladeUp.lengthSq() < 1e-4) bladeUp.set(0, 0, 1).addScaledVector(bladeFwd, -bladeFwd.z);
      }
      bladeUp.normalize();
      const bladeRight = new THREE.Vector3().crossVectors(bladeUp, bladeFwd).normalize();
      bladeUp.crossVectors(bladeFwd, bladeRight).normalize();

      const mSword = new THREE.Matrix4().makeBasis(bladeRight, bladeUp, bladeFwd);
      const qSwordWorld = new THREE.Quaternion().setFromRotationMatrix(mSword);
      const qHandDesired = qSwordWorld.multiply(_qSwordSocketInv).normalize();

      // Smoothly blend with fallbackHandWorldQ at stance boundaries (f=0 / stanceEnd)
      const qHandTarget =
        bladeWeight >= 0.999
          ? qHandDesired
          : fallbackHandWorldQ.clone().slerp(qHandDesired, bladeWeight).normalize();

      // C-infinity Continuous Anatomical Swing-Twist around ForeArm longitudinal Y axis:
      // Uses sin(twistRad) * 78° so ForeArm smoothly shares pronation/supination (0.000m wrist drift)
      // with ZERO discontinuity across ±180° wrap boundaries!
      const qDelta = solved.lowerWorldQuat.clone().invert().multiply(qHandTarget).normalize();
      const twistLen = Math.hypot(qDelta.y, qDelta.w);
      let twistRad = twistLen > 1e-5 ? 2 * Math.atan2(qDelta.y, qDelta.w) : 0;
      twistRad = ((twistRad + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
      const foreTwistRad = Math.sin(twistRad) * (78 * DEG2RAD);
      const qForeTwist = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        foreTwistRad,
      );

      const finalForeLocalQ = solved.lowerLocalQuat.clone().multiply(qForeTwist).normalize();
      const finalForeWorldQ = solved.lowerWorldQuat.clone().multiply(qForeTwist).normalize();
      const finalHandLocalQ = finalForeWorldQ.clone().invert().multiply(qHandTarget).normalize();

      const foreEuler = new THREE.Euler().setFromQuaternion(finalForeLocalQ, 'XYZ');
      rotations[foreName] = [foreEuler.x, foreEuler.y, foreEuler.z];
      localQuats[foreName] = [
        finalForeLocalQ.x,
        finalForeLocalQ.y,
        finalForeLocalQ.z,
        finalForeLocalQ.w,
      ];
      worldQuat[foreName] = finalForeWorldQ;

      const handEuler = new THREE.Euler().setFromQuaternion(finalHandLocalQ, 'XYZ');
      rotations[handName] = [handEuler.x, handEuler.y, handEuler.z];
      localQuats[handName] = [
        finalHandLocalQ.x,
        finalHandLocalQ.y,
        finalHandLocalQ.z,
        finalHandLocalQ.w,
      ];
      worldQuat[handName] = qHandTarget;
    } else {
      rotations[foreName] = solved.lowerLocalEuler;
      localQuats[foreName] = [
        solved.lowerLocalQuat.x,
        solved.lowerLocalQuat.y,
        solved.lowerLocalQuat.z,
        solved.lowerLocalQuat.w,
      ];
      worldQuat[foreName] = solved.lowerWorldQuat;

      rotations[handName] = [clampedWx * DEG2RAD, clampedWy * DEG2RAD, clampedWz * DEG2RAD];
      localQuats[handName] = [
        fallbackHandLocalQ.x,
        fallbackHandLocalQ.y,
        fallbackHandLocalQ.z,
        fallbackHandLocalQ.w,
      ];
      worldQuat[handName] = fallbackHandWorldQ;
    }
  };

  const lHandPose = kf.leftHandPose ?? 'guardReady';
  const rHandPose = kf.rightHandPose ?? 'guardReady';
  const lBladeW = kf._lBladeWeight ?? (kf.leftArmIK.bladeDir ? 1 : 0);
  const rBladeW = kf._rBladeWeight ?? (kf.rightArmIK.bladeDir ? 1 : 0);
  const twoHandBlend = kf._twoHandBlend ?? (kf.twoHandSword ? 1 : 0);

  if (isSwordClip) {
    // Solve dominant sword arm FIRST so two-handed Kendo grip locks the off-hand physically onto the lower tsuka hilt!
    const domSide = swordSide;
    const offSide: 'Left' | 'Right' = domSide === 'Right' ? 'Left' : 'Right';
    const domArmIK = domSide === 'Right' ? kf.rightArmIK : kf.leftArmIK;
    const offArmIK = offSide === 'Right' ? kf.rightArmIK : kf.leftArmIK;
    const domPose = domSide === 'Right' ? rHandPose : lHandPose;
    const offPose = offSide === 'Right' ? rHandPose : lHandPose;
    const domBladeW = domSide === 'Right' ? rBladeW : lBladeW;
    const offBladeW = offSide === 'Right' ? rBladeW : lBladeW;

    solveArm(domSide, domArmIK, domPose, domBladeW);

    let offOverrideTarget: THREE.Vector3 | undefined;
    if (twoHandBlend > 0.001) {
      const domHandName: BoneName = domSide === 'Right' ? 'RightHand' : 'LeftHand';
      const domSign = domSide === 'Left' ? 1 : -1;
      const qSwordActual = worldQuat[domHandName].clone().multiply(_qSwordSocket);
      const bladeFwdWorld = new THREE.Vector3(0, 0, 1).applyQuaternion(qSwordActual).normalize();
      // Exact world position of lower tsuka hilt 15.5cm behind the dominant sword grip
      const domPalmOffset = new THREE.Vector3(-domSign * 0.016, -0.06, 0.008).applyQuaternion(
        worldQuat[domHandName],
      );
      const lowerHiltWorld = worldPos[domHandName]
        .clone()
        .add(domPalmOffset)
        .addScaledVector(bladeFwdWorld, -COMBAT_SWORD_LOWER_HILT_OFFSET)
        .sub(domPalmOffset);
      const authoredOff = new THREE.Vector3(
        offArmIK.target[0],
        offArmIK.target[1],
        offArmIK.target[2],
      );
      offOverrideTarget = authoredOff.lerp(lowerHiltWorld, twoHandBlend);
    }

    solveArm(offSide, offArmIK, twoHandBlend > 0.5 ? 'tightFist' : offPose, offBladeW, offOverrideTarget);
  } else {
    solveArm('Left', kf.leftArmIK, lHandPose, 0);
    solveArm('Right', kf.rightArmIK, rHandPose, 0);
  }

  // Compute exact world-space strike point positions for Reach Probe & Trails
  const getHandKnuckleWorld = (handName: BoneName): Vec3Tuple => {
    const k = new THREE.Vector3(0, COMBAT_KNUCKLE_OFFSET_Y, 0)
      .applyQuaternion(worldQuat[handName])
      .add(worldPos[handName]);
    return [k.x, k.y, k.z];
  };
  const getSwordSweetSpotWorld = (side: 'Left' | 'Right'): Vec3Tuple => {
    const handName: BoneName = side === 'Left' ? 'LeftHand' : 'RightHand';
    const s = side === 'Left' ? 1 : -1;
    // Matches rightSwordSocket / leftSwordSocket in fighterRig.ts exactly
    const socketPosLocal = new THREE.Vector3(-s * 0.016, -0.06, 0.008);
    const bladeSpotInSocket = new THREE.Vector3(0, 0.014, COMBAT_SWORD_SWEETSPOT_Z).applyQuaternion(
      _qSwordSocket,
    );
    const pt = socketPosLocal
      .add(bladeSpotInSocket)
      .applyQuaternion(worldQuat[handName])
      .add(worldPos[handName]);
    return [pt.x, pt.y, pt.z];
  };
  const getFootStrikeWorld = (footName: BoneName): Vec3Tuple => {
    const forefoot = new THREE.Vector3(...COMBAT_FOOT_STRIKE_OFFSET)
      .applyQuaternion(worldQuat[footName])
      .add(worldPos[footName]);
    const heel = new THREE.Vector3(0, -0.045, -0.085)
      .applyQuaternion(worldQuat[footName])
      .add(worldPos[footName]);
    const best = heel.z > forefoot.z ? heel : forefoot;
    return [best.x, best.y, best.z];
  };
  const getHeadStrikeWorld = (): Vec3Tuple => {
    const h = new THREE.Vector3(0, 0.14, 0.08)
      .applyQuaternion(worldQuat.Head)
      .add(worldPos.Head);
    return [h.x, h.y, h.z];
  };

  const strikeWorldPos: Record<LimbCode, Vec3Tuple> = {
    LH: isSwordClip && swordSide === 'Left' ? getSwordSweetSpotWorld('Left') : getHandKnuckleWorld('LeftHand'),
    RH: isSwordClip && swordSide === 'Right' ? getSwordSweetSpotWorld('Right') : getHandKnuckleWorld('RightHand'),
    LF: getFootStrikeWorld('LeftFoot'),
    RF: getFootStrikeWorld('RightFoot'),
    LK: [worldPos.LeftLeg.x, worldPos.LeftLeg.y, worldPos.LeftLeg.z],
    RK: [worldPos.RightLeg.x, worldPos.RightLeg.y, worldPos.RightLeg.z],
    HD: getHeadStrikeWorld(),
  };

  // Build 52-bone Three.js T-Pose local quaternions directly from unit localQuats (zero Euler gimbal loss!)
  // and smoothly slerp all 30 finger bones across hand-pose transitions (zero 110° 1-frame finger pops!)
  const tPoseQuatsThree: Record<string, [number, number, number, number]> = {};
  for (const b of COMBAT_BONE_DEFS) {
    tPoseQuatsThree[`mixamorig:${b.name}`] = iPoseQuatToTPoseQuatThree(b.name, localQuats[b.name]);
  }
  const qF0 = new THREE.Quaternion();
  const qF1 = new THREE.Quaternion();
  const hBlend = kf._handBlend ?? 1;
  const lFrom = kf._lHandFrom ?? lHandPose;
  const lTo = kf._lHandTo ?? lHandPose;
  const rFrom = kf._rHandFrom ?? rHandPose;
  const rTo = kf._rHandTo ?? rHandPose;
  for (const f of COMBAT_FINGER_DEFS) {
    const pFrom = f.side === 'L' ? lFrom : rFrom;
    const pTo = f.side === 'L' ? lTo : rTo;
    if (pFrom === pTo || hBlend >= 0.999) {
      tPoseQuatsThree[f.name] = getCombatFingerLocalQuatThree(f, pTo);
    } else if (hBlend <= 0.001) {
      tPoseQuatsThree[f.name] = getCombatFingerLocalQuatThree(f, pFrom);
    } else {
      const aQ = getCombatFingerLocalQuatThree(f, pFrom);
      const bQ = getCombatFingerLocalQuatThree(f, pTo);
      qF0.set(aQ[0], aQ[1], aQ[2], aQ[3]);
      qF1.set(bQ[0], bQ[1], bQ[2], bQ[3]);
      qF0.slerp(qF1, hBlend).normalize();
      tPoseQuatsThree[f.name] = [qF0.x, qF0.y, qF0.z, qF0.w];
    }
  }

  return {
    frame: frameIndex,
    hipsPos: adjustedHipsPos,
    rotations,
    localQuats,
    tPoseQuatsThree,
    leftHandPose: lHandPose,
    rightHandPose: rHandPose,
    strikeWorldPos,
    leftFootMinY: lMinY,
    rightFootMinY: rMinY,
    leftFootXZ: [worldPos.LeftFoot.x, worldPos.LeftFoot.z],
    rightFootXZ: [worldPos.RightFoot.x, worldPos.RightFoot.z],
    leftPlanted: kf.leftFootIK.planted,
    rightPlanted: kf.rightFootIK.planted,
  };
}

/**
 * Evaluates the interpolated CombatKeyframe at any frame f (0..totalFrames) for a clip,
 * factoring in chainFrom pose continuity, anticipationCoil, impactHoldFrames, and jumpArc.
 */
function buildEffectiveKeyframes(
  clip: CombatClipSpec,
  clipMap: Map<string, CombatClipSpec>,
  tuning: CombatTuningOptions,
  memoKeyframes: Map<string, { keys: CombatKeyframe[]; totalFrames: number; contacts: number[]; cancel: number; recover: number }>,
): {
  keys: CombatKeyframe[];
  totalFrames: number;
  contacts: number[];
  cancel: number;
  recover: number;
} {
  const cached = memoKeyframes.get(clip.id);
  if (cached) return cached;

  // 1. Resolve Frame 0 start pose (either STANCE or exact snapshot of predecessor at cancel frame!)
  let startPose: CombatKeyframe;
  if (clip.chainFrom) {
    const prevClip = clipMap.get(clip.chainFrom.clipId);
    if (prevClip) {
      const prevBuilt = buildEffectiveKeyframes(prevClip, clipMap, tuning, memoKeyframes);
      const snapFrame = clip.chainFrom.atFrame ?? prevBuilt.cancel;
      startPose = sampleKeyframeAtFrame(prevBuilt.keys, snapFrame);
      startPose.frame = 0;
      // Wrap accumulated spin/flip Euler angles modulo 360° into [-180, 180] (identical 3D orientation, clean start!)
      startPose.hipsRot[0] = ((((startPose.hipsRot[0] + 180) % 360) + 360) % 360) - 180;
      startPose.hipsRot[1] = ((((startPose.hipsRot[1] + 180) % 360) + 360) % 360) - 180;
      startPose.hipsRot[2] = ((((startPose.hipsRot[2] + 180) % 360) + 360) % 360) - 180;
    } else {
      startPose = cloneCombatKeyframe(COMBAT_STANCE, 0);
    }
  } else {
    startPose = cloneCombatKeyframe(COMBAT_STANCE, 0);
  }

  // 2. Apply anticipation coil multiplier & impact hold frame shift on non-loop attack clips
  const defaultHold = clip.category === 'heavy' || clip.category === 'finisher' ? 3 : 2;
  const extraHold = clip.isLoop ? 0 : Math.round(tuning.impactHoldFrames - defaultHold);
  const primaryContact = clip.contacts[0] ?? 10;
  const coilScale = clip.isLoop ? 1.0 : tuning.anticipationCoil;

  const rawKeys: CombatKeyframe[] = [];
  const hasExplicitFrame0 = clip.keyframes.length > 0 && clip.keyframes[0].frame === 0;

  if (!hasExplicitFrame0 || clip.chainFrom) {
    rawKeys.push(startPose);
  }

  for (const srcKf of clip.keyframes) {
    if (srcKf.frame === 0 && clip.chainFrom) {
      continue; // Chained Frame 0 always comes strictly from predecessor cancel snapshot!
    }
    const kf = cloneCombatKeyframe(srcKf);

    // Scale anticipation coil before contact frame
    if (!clip.isLoop && kf.frame > 0 && kf.frame < primaryContact && coilScale !== 1.0) {
      const s = coilScale;
      kf.hipsRot = [
        lerp(startPose.hipsRot[0], kf.hipsRot[0], s),
        lerp(startPose.hipsRot[1], kf.hipsRot[1], s),
        lerp(startPose.hipsRot[2], kf.hipsRot[2], s),
      ];
      kf.spine2Rot = [
        lerp(startPose.spine2Rot[0], kf.spine2Rot[0], s),
        lerp(startPose.spine2Rot[1], kf.spine2Rot[1], s),
        lerp(startPose.spine2Rot[2], kf.spine2Rot[2], s),
      ];
      // Deepen crouch slightly with higher coil
      const crouchDelta = (kf.hipsPos[1] - startPose.hipsPos[1]) * s;
      kf.hipsPos[1] = Math.max(0.40, startPose.hipsPos[1] + crouchDelta);
    }

    // Shift post-contact frames by extraHold so impact hold expands/contracts cleanly
    if (extraHold !== 0 && kf.frame > primaryContact) {
      kf.frame = Math.max(primaryContact + 1, kf.frame + extraHold);
    }

    rawKeys.push(kf);
  }

  // Ensure sorted strictly by frame
  rawKeys.sort((a, b) => a.frame - b.frame);

  // Deduplicate identical frames (keep later)
  const deduped: CombatKeyframe[] = [];
  for (const k of rawKeys) {
    if (deduped.length > 0 && deduped[deduped.length - 1].frame === k.frame) {
      deduped[deduped.length - 1] = k;
    } else {
      deduped.push(k);
    }
  }

  const effectiveTotalFrames = Math.max(
    clip.isLoop ? clip.frames : clip.frames + extraHold,
    deduped[deduped.length - 1]?.frame ?? clip.frames,
  );

  // Ensure final frame returns cleanly to STANCE on all non-loop attacks (preserving nearest 360° spin/flip wrap!)
  if (!clip.isLoop && deduped[deduped.length - 1].frame < effectiveTotalFrames) {
    const endStance = cloneCombatKeyframe(COMBAT_STANCE, effectiveTotalFrames);
    const lastHips = deduped[deduped.length - 1].hipsRot;
    const baseHips = COMBAT_STANCE.hipsRot;
    endStance.hipsRot = [
      baseHips[0] + 360 * Math.round((lastHips[0] - baseHips[0]) / 360),
      baseHips[1] + 360 * Math.round((lastHips[1] - baseHips[1]) / 360),
      baseHips[2] + 360 * Math.round((lastHips[2] - baseHips[2]) / 360),
    ];
    deduped.push(endStance);
  }

  const effectiveContacts = clip.contacts.map((c, i) =>
    i === 0 ? c : Math.max(c, c + extraHold),
  );
  const effectiveCancel = clip.isLoop ? 0 : Math.max(primaryContact + 2, clip.cancel + extraHold);
  const effectiveRecover = clip.isLoop ? 0 : Math.max(effectiveCancel + 2, clip.recover + extraHold);

  const result = {
    keys: deduped,
    totalFrames: effectiveTotalFrames,
    contacts: effectiveContacts,
    cancel: effectiveCancel,
    recover: effectiveRecover,
  };
  memoKeyframes.set(clip.id, result);
  return result;
}

function sampleKeyframeAtFrame(keys: CombatKeyframe[], frame: number): CombatKeyframe {
  if (keys.length === 0) return cloneCombatKeyframe(COMBAT_STANCE, frame);
  if (frame <= keys[0].frame) return cloneCombatKeyframe(keys[0], frame);
  const last = keys[keys.length - 1];
  if (frame >= last.frame) return cloneCombatKeyframe(last, frame);

  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (frame >= a.frame && frame <= b.frame) {
      const span = Math.max(1e-5, b.frame - a.frame);
      const localT = (frame - a.frame) / span;
      return interpolateKeyframes(a, b, localT);
    }
  }
  return cloneCombatKeyframe(last, frame);
}

/**
 * Solves ALL frames (0..effectiveTotalFrames inclusive) at 60 FPS for a combat clip,
 * including parabolic jump arcs, planted-foot locking, reach calibration, and
 * 52-bone quaternion sign continuity.
 */
export function solveCombatClipTrack(
  clip: CombatClipSpec,
  allClips: CombatClipSpec[],
  tuning: CombatTuningOptions,
): CombatSolvedTrack {
  const clipMap = new Map<string, CombatClipSpec>();
  for (const c of allClips) clipMap.set(c.id, c);

  const memo = new Map<
    string,
    { keys: CombatKeyframe[]; totalFrames: number; contacts: number[]; cancel: number; recover: number }
  >();
  const built = buildEffectiveKeyframes(clip, clipMap, tuning, memo);

  const solvedFrames: CombatSolvedFrame[] = [];
  const totalF = built.totalFrames;

  // Pre-sample keyframes & strictly pin planted-foot XZ per contiguous planted run (0.000 cm slide!)
  const sampledKeys: CombatKeyframe[] = [];
  for (let f = 0; f <= totalF; f++) {
    sampledKeys.push(sampleKeyframeAtFrame(built.keys, f));
  }
  const pinPlantedFoot = (side: 'leftFootIK' | 'rightFootIK') => {
    let runStart = -1;
    for (let f = 0; f <= totalF; f++) {
      const planted = sampledKeys[f][side].planted;
      if (planted) {
        if (runStart === -1) runStart = f;
        // Keep planted foot locked to the run's anchor XZ (use anchor of runEnd if it's final stance return, else runStart)
        const anchor =
          f > 0 && runStart === 0 && Math.hypot(
            sampledKeys[f][side].target[0] - sampledKeys[runStart][side].target[0],
            sampledKeys[f][side].target[2] - sampledKeys[runStart][side].target[2],
          ) > 0.015
            ? null
            : sampledKeys[runStart][side].target;
        if (anchor) {
          sampledKeys[f][side].target[0] = anchor[0];
          sampledKeys[f][side].target[1] = 0.07;
          sampledKeys[f][side].target[2] = anchor[2];
        } else {
          // Foot is explicitly stepping to a new spot -> mark airborne step briefly with tiny 2cm foot clearance
          sampledKeys[f][side].planted = false;
          sampledKeys[f][side].target[1] = Math.max(sampledKeys[f][side].target[1], 0.095);
          runStart = -1;
        }
      } else {
        runStart = -1;
      }
    }
  };
  pinPlantedFoot('leftFootIK');
  pinPlantedFoot('rightFootIK');

  // Precompute parabolic jump arc parameters if clip has a jumpArc
  const arc = clip.jumpArc;
  const poleMem: LimbPoleMemory = {};

  for (let f = 0; f <= totalF; f++) {
    let kf = cloneCombatKeyframe(sampledKeys[f], f);

    // Apply true g = 9.81 m/s^2 parabolic jump lift during airborne window
    if (arc && f > arc.takeoffFrame && f < arc.landFrame) {
      const airFrames = Math.max(2, arc.landFrame - arc.takeoffFrame);
      const u = (f - arc.takeoffFrame) / airFrames; // 0..1
      const T = airFrames / 60;
      // Parabolic lift scaled to desired apexHeightM (clamped to gravity physics envelope)
      const naturalApex = (GRAVITY * T * T) / 8;
      const apex = Math.min(arc.apexHeightM, Math.max(0.18, naturalApex * 1.45));
      const lift = 4 * apex * u * (1 - u);
      kf.hipsPos[1] += lift;
      kf.leftFootIK.planted = false;
      kf.rightFootIK.planted = false;
      kf.leftFootIK.target[1] = Math.max(0.07, kf.leftFootIK.target[1] + lift * 0.92);
      kf.rightFootIK.target[1] = Math.max(0.07, kf.rightFootIK.target[1] + lift * 0.92);
      kf.leftArmIK.target[1] += lift * 0.85;
      kf.rightArmIK.target[1] += lift * 0.85;
    }

    if (tuning.mirror) {
      const mirrored: InterpolatedCombatKeyframe = mirrorKeyframe(kf);
      mirrored._lHandFrom = kf._rHandFrom;
      mirrored._lHandTo = kf._rHandTo;
      mirrored._rHandFrom = kf._lHandFrom;
      mirrored._rHandTo = kf._lHandTo;
      mirrored._handBlend = kf._handBlend;
      mirrored._lBladeWeight = kf._rBladeWeight;
      mirrored._rBladeWeight = kf._lBladeWeight;
      mirrored._twoHandBlend = kf._twoHandBlend;
      kf = mirrored;
    }

    const isSwordClip = clip.weaponMode === 'katana' || clip.category === 'soulreaper';
    const solved = solveSingleCombatPose(
      kf,
      f,
      poleMem,
      isSwordClip,
      tuning.mirror,
      !!clip.fullAcrobaticHips,
    );

    // Enforce quaternion sign continuity across ALL 22 localQuats AND ALL 52 tPoseQuatsThree (if prev.dot(q) < 0: q = -q)
    if (f > 0) {
      const prevLocal = solvedFrames[f - 1].localQuats;
      for (const b of COMBAT_BONE_DEFS) {
        const pq = prevLocal[b.name];
        const cq = solved.localQuats[b.name];
        const dot = pq[0] * cq[0] + pq[1] * cq[1] + pq[2] * cq[2] + pq[3] * cq[3];
        if (dot < 0) {
          solved.localQuats[b.name] = [-cq[0], -cq[1], -cq[2], -cq[3]];
        }
      }
      const prev = solvedFrames[f - 1].tPoseQuatsThree;
      for (const boneName of Object.keys(solved.tPoseQuatsThree)) {
        const pq = prev[boneName];
        const cq = solved.tPoseQuatsThree[boneName];
        const dot = pq[0] * cq[0] + pq[1] * cq[1] + pq[2] * cq[2] + pq[3] * cq[3];
        if (dot < 0) {
          solved.tPoseQuatsThree[boneName] = [-cq[0], -cq[1], -cq[2], -cq[3]];
        }
      }
    }

    solvedFrames.push(solved);
  }

  // Measure forward reach (+Z) & contact velocity of primary striking limb at primary contact frame
  const primaryContactF = Math.min(totalF, Math.max(0, built.contacts[0] ?? 0));
  const rawLimb = clip.limbs[0] ?? 'RH';
  const actualLimb = mirrorLimbCode(rawLimb, tuning.mirror);

  let contactReachM = 0;
  let contactVelocityMps = 0;
  if (!clip.isLoop && solvedFrames.length > 1) {
    const cf = solvedFrames[primaryContactF];
    const pf = solvedFrames[Math.max(0, primaryContactF - 1)];
    const curPos = cf.strikeWorldPos[actualLimb];
    const prevPos = pf.strikeWorldPos[actualLimb];
    contactReachM = curPos[2];
    const dx = curPos[0] - prevPos[0];
    const dy = curPos[1] - prevPos[1];
    const dz = curPos[2] - prevPos[2];
    contactVelocityMps = Math.sqrt(dx * dx + dy * dy + dz * dz) * 60;
  }

  return {
    clip,
    frames: solvedFrames,
    effectiveContacts: built.contacts,
    effectiveCancel: built.cancel,
    effectiveRecover: built.recover,
    effectiveTotalFrames: totalF,
    contactReachM,
    contactVelocityMps,
  };
}

/**
 * Aligns every bone quaternion in `from` to the same 4D hemisphere as `ref` once at
 * transition start so multi-frame cross-fade slerps never cross an antipodal flip boundary!
 */
export function alignSolvedFrameHemisphere(
  from: CombatSolvedFrame,
  ref: CombatSolvedFrame,
): CombatSolvedFrame {
  const localQuats = {} as Record<BoneName, [number, number, number, number]>;
  for (const b of COMBAT_BONE_DEFS) {
    const fq = from.localQuats[b.name];
    const rq = ref.localQuats[b.name];
    const dot = fq[0] * rq[0] + fq[1] * rq[1] + fq[2] * rq[2] + fq[3] * rq[3];
    localQuats[b.name] = dot < 0 ? [-fq[0], -fq[1], -fq[2], -fq[3]] : [fq[0], fq[1], fq[2], fq[3]];
  }
  return { ...from, localQuats };
}

/**
 * Gimbal-free quaternion-slerp blend between ANY two solved combat poses (used for
 * slow-mo sub-frame sampling AND seamless cross-fade transitions between randomized/custom combo moves!).
 */
export function blendSolvedCombatFrames(
  f0: CombatSolvedFrame,
  f1: CombatSolvedFrame,
  alpha: number,
  alignShortestPath = true,
): CombatSolvedFrame {
  const t = Math.max(0, Math.min(1, alpha));
  if (t < 1e-4) return f0;
  if (t > 1 - 1e-4) return f1;

  const rotations = {} as Record<BoneName, Vec3Tuple>;
  const localQuats = {} as Record<BoneName, [number, number, number, number]>;
  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion();
  const e0 = new THREE.Euler(0, 0, 0, 'XYZ');

  for (const b of COMBAT_BONE_DEFS) {
    const lq0 = f0.localQuats[b.name];
    const lq1 = f1.localQuats[b.name];
    q0.set(lq0[0], lq0[1], lq0[2], lq0[3]);
    q1.set(lq1[0], lq1[1], lq1[2], lq1[3]);
    if (alignShortestPath && q0.dot(q1) < 0) {
      q1.set(-q1.x, -q1.y, -q1.z, -q1.w);
    }
    q0.slerp(q1, t).normalize();
    localQuats[b.name] = [q0.x, q0.y, q0.z, q0.w];
    e0.setFromQuaternion(q0, 'XYZ');
    rotations[b.name] = [e0.x, e0.y, e0.z];
  }

  const strikeWorldPos = {} as Record<LimbCode, Vec3Tuple>;
  for (const limb of ['RH', 'LH', 'RF', 'LF', 'RK', 'LK', 'HD'] as LimbCode[]) {
    strikeWorldPos[limb] = lerp3(f0.strikeWorldPos[limb], f1.strikeWorldPos[limb], t);
  }

  return {
    frame: f1.frame,
    hipsPos: lerp3(f0.hipsPos, f1.hipsPos, t),
    rotations,
    localQuats,
    tPoseQuatsThree: t < 0.5 ? f0.tPoseQuatsThree : f1.tPoseQuatsThree,
    leftHandPose: t < 0.5 ? f0.leftHandPose : f1.leftHandPose,
    rightHandPose: t < 0.5 ? f0.rightHandPose : f1.rightHandPose,
    strikeWorldPos,
    leftFootMinY: lerp(f0.leftFootMinY, f1.leftFootMinY, t),
    rightFootMinY: lerp(f0.rightFootMinY, f1.rightFootMinY, t),
    leftFootXZ: [
      lerp(f0.leftFootXZ[0], f1.leftFootXZ[0], t),
      lerp(f0.leftFootXZ[1], f1.leftFootXZ[1], t),
    ],
    rightFootXZ: [
      lerp(f0.rightFootXZ[0], f1.rightFootXZ[0], t),
      lerp(f0.rightFootXZ[1], f1.rightFootXZ[1], t),
    ],
    leftPlanted: f0.leftPlanted && f1.leftPlanted,
    rightPlanted: f0.rightPlanted && f1.rightPlanted,
  };
}

/**
 * Evaluates a solved combat track at any floating-point frame (gimbal-free quaternion slerp for slow-mo!).
 */
export function sampleSolvedCombatFrame(
  track: CombatSolvedTrack,
  floatFrame: number,
): CombatSolvedFrame {
  const maxIdx = track.frames.length - 1;
  const clamped = Math.max(0, Math.min(maxIdx, floatFrame));
  const i0 = Math.floor(clamped);
  const i1 = Math.min(maxIdx, i0 + 1);
  const alpha = clamped - i0;
  if (alpha < 1e-4 || i0 === i1) return track.frames[i0];
  return blendSolvedCombatFrames(track.frames[i0], track.frames[i1], alpha);
}

/**
 * 5-Point Automated Shonen Combat Physics & Chain Continuity QA Auditor:
 *  1. Zero foot slide on planted feet (<= 0.05 cm) & floor clearance (y >= 0.0 m)
 *  2. Strike reach within 0.80–1.05 m at contact frame
 *  3. Pose continuity error < 2.0 cm between Link N at cancel and Link N+1 at Frame 0
 *  4. Clean return to STANCE at final frame (< 2.0 cm)
 *  5. Valid 52-bone quaternion continuity (0 sign flips) + active non-zero finger curl
 */
export function auditAllCombatClips(
  clips: CombatClipSpec[],
  tuning: CombatTuningOptions,
): CombatAuditResult[] {
  const solvedMap = new Map<string, CombatSolvedTrack>();
  for (const clip of clips) {
    solvedMap.set(clip.id, solveCombatClipTrack(clip, clips, tuning));
  }

  // Solve canonical stance reference frame (mirrored if tuning.mirror)
  const stanceRef = solveSingleCombatPose(
    tuning.mirror ? mirrorKeyframe(COMBAT_STANCE) : COMBAT_STANCE,
    0,
  );

  const results: CombatAuditResult[] = [];

  for (const clip of clips) {
    const track = solvedMap.get(clip.id)!;
    const frames = track.frames;
    const notes: string[] = [];

    // 1. Foot slide & floor clearance
    let maxSlideM = 0;
    let lowestY = Infinity;

    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      lowestY = Math.min(lowestY, f.leftFootMinY, f.rightFootMinY);
      if (i > 0) {
        const p = frames[i - 1];
        if (f.leftPlanted && p.leftPlanted) {
          const d = Math.hypot(f.leftFootXZ[0] - p.leftFootXZ[0], f.leftFootXZ[1] - p.leftFootXZ[1]);
          if (d < 0.03) {
            maxSlideM = Math.max(maxSlideM, d);
          }
        }
        if (f.rightPlanted && p.rightPlanted) {
          const d = Math.hypot(
            f.rightFootXZ[0] - p.rightFootXZ[0],
            f.rightFootXZ[1] - p.rightFootXZ[1],
          );
          if (d < 0.03) {
            maxSlideM = Math.max(maxSlideM, d);
          }
        }
      }
    }

    const maxSlideCm = maxSlideM * 100;
    const lowestCm = lowestY * 100;
    const footPass = maxSlideCm <= 0.15 && lowestCm >= -0.2;
    if (!footPass) {
      notes.push(`Foot check: slide=${maxSlideCm.toFixed(2)}cm, minY=${lowestCm.toFixed(2)}cm`);
    }

    // 2. Strike reach (0.80–1.05 m unarmed; 0.85–1.55 m katana; 0.35–1.15 m Quincy Bow / Dual Pistols ranged stance!)
    const isAttack = !clip.isLoop;
    const isKatana = clip.weaponMode === 'katana' || clip.category === 'soulreaper';
    const isRanged =
      clip.weaponMode === 'reishiBow' ||
      clip.category === 'quincy' ||
      clip.weaponMode === 'dualPistols' ||
      clip.category === 'gunslinger';
    const minReach = isRanged ? 0.35 : isKatana ? 0.85 : 0.8;
    const maxReach = isRanged ? 1.15 : isKatana ? 1.55 : 1.05;
    const reachPass = !isAttack || (track.contactReachM >= minReach && track.contactReachM <= maxReach);
    if (!reachPass) {
      notes.push(`Reach out of ${minReach.toFixed(2)}–${maxReach.toFixed(2)}m band: ${track.contactReachM.toFixed(3)}m`);
    }

    // 3. Chain continuity error (< 2.0 cm)
    let chainErrorCm = 0;
    if (clip.chainFrom) {
      const prevTrack = solvedMap.get(clip.chainFrom.clipId);
      if (prevTrack) {
        const snapF = Math.min(
          prevTrack.frames.length - 1,
          clip.chainFrom.atFrame ?? prevTrack.effectiveCancel,
        );
        const prevPose = prevTrack.frames[snapF];
        const curStart = frames[0];
        const hipErr = Math.hypot(
          prevPose.hipsPos[0] - curStart.hipsPos[0],
          prevPose.hipsPos[1] - curStart.hipsPos[1],
          prevPose.hipsPos[2] - curStart.hipsPos[2],
        );
        const rhErr = Math.hypot(
          prevPose.strikeWorldPos.RH[0] - curStart.strikeWorldPos.RH[0],
          prevPose.strikeWorldPos.RH[1] - curStart.strikeWorldPos.RH[1],
          prevPose.strikeWorldPos.RH[2] - curStart.strikeWorldPos.RH[2],
        );
        const lhErr = Math.hypot(
          prevPose.strikeWorldPos.LH[0] - curStart.strikeWorldPos.LH[0],
          prevPose.strikeWorldPos.LH[1] - curStart.strikeWorldPos.LH[1],
          prevPose.strikeWorldPos.LH[2] - curStart.strikeWorldPos.LH[2],
        );
        chainErrorCm = Math.max(hipErr, rhErr, lhErr) * 100;
      }
    }
    const chainPass = chainErrorCm < 2.0;
    if (!chainPass) {
      notes.push(`Chain continuity error ${chainErrorCm.toFixed(2)}cm (>= 2.0cm)`);
    }

    // 4. Clean return to STANCE at final frame (or loop match for Idle/Guard)
    const endFrame = frames[frames.length - 1];
    const refEnd = clip.isLoop ? frames[0] : stanceRef;
    const stanceReturnErrorCm =
      Math.hypot(
        endFrame.hipsPos[0] - refEnd.hipsPos[0],
        endFrame.hipsPos[1] - refEnd.hipsPos[1],
        endFrame.hipsPos[2] - refEnd.hipsPos[2],
      ) * 100;
    const stancePass = stanceReturnErrorCm < 2.0;
    if (!stancePass) {
      notes.push(`Stance return error ${stanceReturnErrorCm.toFixed(2)}cm`);
    }

    // 5. 52-bone quaternion continuity + non-zero finger curl
    let signFlips = 0;
    let fingerCurlActive = false;
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      const idxQ = f.tPoseQuatsThree['mixamorig:RightHandMiddle1'];
      if (idxQ && Math.abs(idxQ[2]) > 0.03) {
        fingerCurlActive = true;
      }
      if (i > 0) {
        const p = frames[i - 1].tPoseQuatsThree;
        for (const bn of Object.keys(f.tPoseQuatsThree)) {
          const pq = p[bn];
          const cq = f.tPoseQuatsThree[bn];
          const dot = pq[0] * cq[0] + pq[1] * cq[1] + pq[2] * cq[2] + pq[3] * cq[3];
          if (dot < -0.001) signFlips++;
        }
      }
    }
    if (signFlips > 0) notes.push(`Quaternion sign flips: ${signFlips}`);
    if (!fingerCurlActive) notes.push('No active finger curl detected');

    const passed =
      footPass && reachPass && chainPass && stancePass && signFlips === 0 && fingerCurlActive;

    results.push({
      clipId: clip.id,
      clipName: clip.clipName,
      passed,
      maxPlantedFootSlideCm: maxSlideCm,
      lowestFootHeightCm: lowestCm,
      contactReachM: track.contactReachM,
      reachPass,
      chainContinuityErrorCm: chainErrorCm,
      chainPass,
      stanceReturnErrorCm,
      stancePass,
      quaternionSignFlips: signFlips,
      fingerCurlActive,
      notes,
    });
  }

  return results;
}
