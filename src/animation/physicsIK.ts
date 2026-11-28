import * as THREE from 'three';
import {
  AnimationClipSpec,
  BONE_DEFS,
  BoneName,
  EvaluatedPose,
  TuningOptions,
  Vec3Tuple,
} from './rigSpec';

export const GRAVITY = 9.81;
export const SOLVE_FPS = 60;
const DT = 1 / SOLVE_FPS;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

// Anatomical leg segment lengths matching BONE_DEFS in rigSpec.ts
const HIP_OFFSET_X = 0.115;
const HIP_OFFSET_Y = -0.04;
const THIGH_LEN = 0.47;
const SHIN_LEN = 0.45;
const ANKLE_HEIGHT = 0.08;
const BALL_FWD = 0.15;
const TOE_LEN = 0.11;
const HEEL_BACK = -0.05;

export type FingerMode = 'ballWrap' | 'openSpread' | 'athleticRelaxed';

export interface FootContactEvent {
  type: 'LeftFootPlant' | 'LeftFootLift' | 'RightFootPlant' | 'RightFootLift';
  frame: number;
  timeSec: number;
  normalizedTime: number;
}

export interface SolvedFrame {
  rootPos: Vec3Tuple;
  rotations: Record<BoneName, Vec3Tuple>;
  ballPos: Vec3Tuple;
  ballSpin: number;
  leftPlanted: boolean;
  rightPlanted: boolean;
  leftFingerMode: FingerMode;
  rightFingerMode: FingerMode;
  leftFootAnchor: [number, number] | null;
  rightFootAnchor: [number, number] | null;
}

export interface ClipPhysicsAudit {
  clipId: string;
  blenderName: string;
  title: string;
  category: AnimationClipSpec['category'];
  durationSec: number;
  totalFrames: number;
  /** Maximum Euclidean XZ displacement of either foot during any planted contact (cm). Target: < 1.0 cm */
  maxPlantedFootSlideCm: number;
  /** Global minimum height of heel/ankle/ball/toe of either foot across all frames (cm). Target: >= 0.0 cm */
  lowestFootHeightCm: number;
  /** True if clip has an airborne parabolic jump */
  hasJump: boolean;
  /** Measured hip rise from takeoff to apex (meters) */
  jumpRiseM: number;
  /** Measured rise time from takeoff to apex (seconds) */
  measuredRiseTimeSec: number;
  /** Theoretical rise time sqrt(2h/g) (seconds) */
  formulaRiseTimeSec: number;
  /** Measured total airborne hang time (seconds) */
  measuredHangTimeSec: number;
  /** Theoretical total hang time sqrt(2h_rise/g) + sqrt(2h_fall/g) (seconds) */
  formulaHangTimeSec: number;
  /** Absolute difference between measured and formula hang time (ms) */
  hangTimeErrorMs: number;
  /** Exact takeoff & land frames (1-based action frame indices) */
  takeoffFrame: number | null;
  landFrame: number | null;
  /** Largest frame-to-frame change in hip speed magnitude (m/s per 60fps frame) */
  maxHipSpeedDeltaMps: number;
  /** Peak cumulative spine forward bend (degrees). Target: <= 45° */
  maxSpineFoldDeg: number;
  /** Detected foot plant and lift frames */
  footEvents: FootContactEvent[];
  /** True if every quantitative requirement passes */
  passed: boolean;
}

export interface SolvedClipTrack {
  frames: SolvedFrame[];
  durationSec: number;
  audit: ClipPhysicsAudit;
}

export type RawPoseEvaluator = (
  clip: AnimationClipSpec,
  normalizedTime: number,
  tuning: TuningOptions,
) => EvaluatedPose;

// Pre-allocated math helpers (zero GC)
const _e = new THREE.Euler(0, 0, 0, 'XYZ');
const _qHips = new THREE.Quaternion();
const _qUp = new THREE.Quaternion();
const _qLeg = new THREE.Quaternion();
const _qFoot = new THREE.Quaternion();
const _qToe = new THREE.Quaternion();
const _qFootWorld = new THREE.Quaternion();
const _qToeWorld = new THREE.Quaternion();
const _qTmp = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _mBasis = new THREE.Matrix4();

const _vHip = new THREE.Vector3();
const _vKnee = new THREE.Vector3();
const _vAnkle = new THREE.Vector3();
const _vBall = new THREE.Vector3();
const _vHeel = new THREE.Vector3();
const _vToe = new THREE.Vector3();
const _vToAnkle = new THREE.Vector3();
const _vU = new THREE.Vector3();
const _vPole = new THREE.Vector3();
const _vBend = new THREE.Vector3();
const _vX = new THREE.Vector3();
const _vY = new THREE.Vector3();
const _vZ = new THREE.Vector3();
const _vThighDir = new THREE.Vector3();
const _vShinDir = new THREE.Vector3();
const _vStep = new THREE.Vector3();

interface FootPointsWorld {
  hip: [number, number, number];
  ankle: [number, number, number];
  heel: [number, number, number];
  ball: [number, number, number];
  toe: [number, number, number];
  minY: number;
}

function computeFootPointsFK(
  rootPos: Vec3Tuple,
  rotations: Record<BoneName, Vec3Tuple>,
  side: 'Left' | 'Right',
): FootPointsWorld {
  const rH = rotations.Hips;
  _e.set(rH[0], rH[1], rH[2], 'XYZ');
  _qHips.setFromEuler(_e);

  const dirX = side === 'Left' ? HIP_OFFSET_X : -HIP_OFFSET_X;
  _vStep.set(dirX, HIP_OFFSET_Y, 0).applyQuaternion(_qHips);
  _vHip.set(rootPos[0], rootPos[1], rootPos[2]).add(_vStep);

  const rUp = rotations[`${side}UpLeg`];
  _e.set(rUp[0], rUp[1], rUp[2], 'XYZ');
  _qUp.setFromEuler(_e).premultiply(_qHips);
  _vStep.set(0, -THIGH_LEN, 0).applyQuaternion(_qUp);
  _vKnee.copy(_vHip).add(_vStep);

  const rLeg = rotations[`${side}Leg`];
  _e.set(rLeg[0], rLeg[1], rLeg[2], 'XYZ');
  _qLeg.setFromEuler(_e).premultiply(_qUp);
  _vStep.set(0, -SHIN_LEN, 0).applyQuaternion(_qLeg);
  _vAnkle.copy(_vKnee).add(_vStep);

  const rFoot = rotations[`${side}Foot`];
  _e.set(rFoot[0], rFoot[1], rFoot[2], 'XYZ');
  _qFoot.setFromEuler(_e).premultiply(_qLeg);

  _vStep.set(0, -ANKLE_HEIGHT, HEEL_BACK).applyQuaternion(_qFoot);
  _vHeel.copy(_vAnkle).add(_vStep);

  _vStep.set(0, -ANKLE_HEIGHT, BALL_FWD).applyQuaternion(_qFoot);
  _vBall.copy(_vAnkle).add(_vStep);

  const rToe = rotations[`${side}ToeBase`];
  _e.set(rToe[0], rToe[1], rToe[2], 'XYZ');
  _qToe.setFromEuler(_e).premultiply(_qFoot);
  _vStep.set(0, 0, TOE_LEN).applyQuaternion(_qToe);
  _vToe.copy(_vBall).add(_vStep);

  const ankleSoleY = _vAnkle.y - ANKLE_HEIGHT;
  const minY = Math.min(_vHeel.y, _vBall.y, _vToe.y, ankleSoleY);

  return {
    hip: [_vHip.x, _vHip.y, _vHip.z],
    ankle: [_vAnkle.x, _vAnkle.y, _vAnkle.z],
    heel: [_vHeel.x, _vHeel.y, _vHeel.z],
    ball: [_vBall.x, _vBall.y, _vBall.z],
    toe: [_vToe.x, _vToe.y, _vToe.z],
    minY,
  };
}

/**
 * Analytical 2-Bone Leg IK Solver.
 * Solves exact UpLeg, Leg, Foot, and ToeBase local XYZ Euler angles so the ankle lands
 * precisely on ankleTarget while keeping the knee on a clean anatomical hinge plane.
 */
function solveAnalyticalLegIK(
  rootPos: Vec3Tuple,
  rotations: Record<BoneName, Vec3Tuple>,
  side: 'Left' | 'Right',
  ankleTarget: [number, number, number],
  footWorldPitchRad: number,
  footWorldYawRad: number,
  toeWorldFlat: boolean,
): void {
  const rH = rotations.Hips;
  _e.set(rH[0], rH[1], rH[2], 'XYZ');
  _qHips.setFromEuler(_e);

  const dirX = side === 'Left' ? HIP_OFFSET_X : -HIP_OFFSET_X;
  _vStep.set(dirX, HIP_OFFSET_Y, 0).applyQuaternion(_qHips);
  _vHip.set(rootPos[0], rootPos[1], rootPos[2]).add(_vStep);
  _vAnkle.set(ankleTarget[0], ankleTarget[1], ankleTarget[2]);

  _vToAnkle.subVectors(_vAnkle, _vHip);
  const rawDist = _vToAnkle.length();
  const maxReach = THIGH_LEN + SHIN_LEN - 0.004;
  const minReach = 0.22;
  const d = Math.max(minReach, Math.min(maxReach, rawDist));

  if (rawDist < 1e-5) {
    _vU.set(0, -1, 0);
  } else {
    _vU.copy(_vToAnkle).divideScalar(rawDist);
  }

  // Natural forward knee pole vector derived from foot/hips yaw with slight outward knee track
  const sinY = Math.sin(footWorldYawRad);
  const cosY = Math.cos(footWorldYawRad);
  const outSign = side === 'Left' ? 1 : -1;
  _vPole.set(sinY + cosY * 0.12 * outSign, 0.08, cosY - sinY * 0.12 * outSign).normalize();

  // Project pole perpendicular to hip->ankle line
  const dotUP = _vU.dot(_vPole);
  _vBend.copy(_vPole).addScaledVector(_vU, -dotUP);
  if (_vBend.lengthSq() < 1e-5) {
    _vBend.set(0, 0, 1);
  } else {
    _vBend.normalize();
  }

  // Law of cosines for exact knee position
  const cosAlpha = Math.max(
    -1,
    Math.min(1, (THIGH_LEN * THIGH_LEN + d * d - SHIN_LEN * SHIN_LEN) / (2 * THIGH_LEN * d)),
  );
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));
  _vKnee
    .copy(_vHip)
    .addScaledVector(_vU, THIGH_LEN * cosAlpha)
    .addScaledVector(_vBend, THIGH_LEN * sinAlpha);

  // Thigh orthonormal basis: -Y points hip->knee, +Z points forward in bend plane
  _vThighDir.subVectors(_vKnee, _vHip).normalize();
  _vY.copy(_vThighDir).negate();
  _vZ.copy(_vBend).addScaledVector(_vThighDir, -_vBend.dot(_vThighDir));
  if (_vZ.lengthSq() < 1e-6) {
    _vZ.set(sinY, 0, cosY);
  } else {
    _vZ.normalize();
  }
  _vX.crossVectors(_vY, _vZ).normalize();
  _vZ.crossVectors(_vX, _vY).normalize();
  _mBasis.makeBasis(_vX, _vY, _vZ);
  _qUp.setFromRotationMatrix(_mBasis);

  // Shin orthonormal basis: -Y points knee->ankle, shares exact hinge X axis with thigh!
  _vShinDir.subVectors(_vAnkle, _vKnee);
  if (_vShinDir.lengthSq() < 1e-6) {
    _vShinDir.copy(_vThighDir);
  } else {
    _vShinDir.normalize();
  }
  _vY.copy(_vShinDir).negate();
  _vZ.crossVectors(_vX, _vY).normalize();
  _mBasis.makeBasis(_vX, _vY, _vZ);
  _qLeg.setFromRotationMatrix(_mBasis);

  // Desired world foot orientation (YXZ: yaw around court up, then pitch for heel-strike/toe-off)
  _e.set(footWorldPitchRad, footWorldYawRad, 0, 'YXZ');
  _qFootWorld.setFromEuler(_e);

  // Desired world toe orientation (flat on hardwood during stance & toe-off)
  _e.set(toeWorldFlat ? 0 : footWorldPitchRad, footWorldYawRad, 0, 'YXZ');
  _qToeWorld.setFromEuler(_e);

  // Convert world quaternions to local XYZ Euler angles
  _qInv.copy(_qHips).invert();
  _qTmp.copy(_qInv).multiply(_qUp).normalize();
  _e.setFromQuaternion(_qTmp, 'XYZ');
  rotations[`${side}UpLeg`] = [_e.x, _e.y, _e.z];

  _qInv.copy(_qUp).invert();
  _qTmp.copy(_qInv).multiply(_qLeg).normalize();
  _e.setFromQuaternion(_qTmp, 'XYZ');
  rotations[`${side}Leg`] = [_e.x, _e.y, _e.z];

  _qInv.copy(_qLeg).invert();
  _qTmp.copy(_qInv).multiply(_qFootWorld).normalize();
  _e.setFromQuaternion(_qTmp, 'XYZ');
  rotations[`${side}Foot`] = [_e.x, _e.y, _e.z];

  _qInv.copy(_qFootWorld).invert();
  _qTmp.copy(_qInv).multiply(_qToeWorld).normalize();
  _e.setFromQuaternion(_qTmp, 'XYZ');
  rotations[`${side}ToeBase`] = [_e.x, _e.y, _e.z];
}

function cubicHermite(p0: number, m0: number, p1: number, m1: number, u: number): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    (2 * u3 - 3 * u2 + 1) * p0 +
    (u3 - 2 * u2 + u) * m0 +
    (-2 * u3 + 3 * u2) * p1 +
    (u3 - u2) * m1
  );
}

/**
 * Smooths a 1D array with zero-phase 3-tap binomial passes while preserving endpoints.
 */
function smoothSeries(arr: number[], passes: number, lockStart = 0, lockEnd = arr.length - 1): void {
  const n = arr.length;
  const tmp = new Array<number>(n);
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < n; i++) tmp[i] = arr[i];
    for (let i = Math.max(1, lockStart + 1); i < Math.min(n - 1, lockEnd); i++) {
      arr[i] = 0.25 * tmp[i - 1] + 0.5 * tmp[i] + 0.25 * tmp[i + 1];
    }
  }
}

/**
 * Enforces athletic torso constraint (total spine fold <= 44 deg), level eyes, and L/R asymmetry.
 */
function enforceAthleticPostureAndAsymmetry(
  rotations: Record<BoneName, Vec3Tuple>,
  clip: AnimationClipSpec,
  t: number,
  isAirborne: boolean,
): void {
  // 1. Keep cumulative spine forward fold strictly <= 44° (never folding past 45°)
  const maxSpineRad = 43.5 * DEG2RAD;
  const sx = rotations.Spine[0];
  const s1x = rotations.Spine1[0];
  const s2x = rotations.Spine2[0];
  const totalFold = sx + s1x + s2x;
  if (totalFold > maxSpineRad) {
    const scale = maxSpineRad / totalFold;
    rotations.Spine[0] *= scale;
    rotations.Spine1[0] *= scale;
    rotations.Spine2[0] *= scale;
  }

  // Keep Hips + Spine combined forward pitch athletic as well
  const hipsPitch = rotations.Hips[0];
  if (hipsPitch > 32 * DEG2RAD) {
    rotations.Hips[0] = 32 * DEG2RAD;
  }

  // 2. Keep head fairly level with eyes tracking rim/ball
  const torsoWorldPitch =
    rotations.Hips[0] + rotations.Spine[0] + rotations.Spine1[0] + rotations.Spine2[0];
  const desiredWorldHeadPitch =
    clip.category === 'dunk' ||
    clip.category === 'layup' ||
    clip.category === 'block' ||
    clip.category === 'jumpshot'
      ? -12 * DEG2RAD // Eyes up on rim/ball
      : 6 * DEG2RAD; // Eyes scanning defender/ball
  const currentWorldHead = torsoWorldPitch + rotations.Neck[0] + rotations.Head[0];
  const headError = desiredWorldHeadPitch - currentWorldHead;
  const clampedCorr = Math.max(-28 * DEG2RAD, Math.min(28 * DEG2RAD, headError * 0.65));
  rotations.Neck[0] += clampedCorr * 0.45;
  rotations.Head[0] += clampedCorr * 0.55;

  // 3. Enforce organic Left/Right asymmetry (arms & airborne legs are NEVER identical!)
  const phaseWave = Math.sin(t * Math.PI * 2.0);
  if (isAirborne) {
    // Stagger airborne knees & hips organically (athletic scissor/trail offset)
    const legStaggerScale = clip.id === 'form_nikola_jokic' ? 0.35 : clip.id.startsWith('form_') ? 0.55 : 1.0;
    rotations.LeftUpLeg[0] -= 6.5 * legStaggerScale * DEG2RAD;
    rotations.RightUpLeg[0] += 5.5 * legStaggerScale * DEG2RAD;
    rotations.LeftLeg[0] += 8.0 * legStaggerScale * DEG2RAD;
    rotations.RightLeg[0] = Math.max(0.12, rotations.RightLeg[0] - 4.0 * legStaggerScale * DEG2RAD);
  }
  // Subtle independent arm timing offset so Left and Right arms never mirror identically
  // Keep offset compact during two-hand standing holds & signature shooting forms so set-point geometry stays razor-true
  const twoHandStandingHold =
    clip.id.startsWith('standing_') &&
    t <= clip.peakTime + 0.02 &&
    (clip.id.includes('_2h_') || t < 0.32);
  const shootingFormHold = clip.id.startsWith('form_') && t <= clip.peakTime + 0.06;
  const armAsymScale = shootingFormHold ? 0.2 : twoHandStandingHold ? 0.28 : 1.0;
  rotations.LeftArm[0] += (2.8 + 1.8 * phaseWave) * armAsymScale * DEG2RAD;
  rotations.RightArm[0] -= (2.4 - 1.6 * phaseWave) * armAsymScale * DEG2RAD;
  rotations.LeftForeArm[0] -= 3.2 * armAsymScale * DEG2RAD;
  rotations.RightForeArm[0] += 2.6 * armAsymScale * DEG2RAD;
}

/**
 * Determines realistic finger curl/spread mode for each hand at normalized time t.
 */
function resolveFingerModes(
  clip: AnimationClipSpec,
  t: number,
  mirror: boolean,
): { left: FingerMode; right: FingerMode } {
  let active: 'Left' | 'Right' | 'Both' =
    clip.activeHand === 'LeftHand' ? 'Left' : 'Right';
  if (clip.id.includes('_2h_')) {
    active = 'Both';
  } else if (mirror) {
    active = active === 'Left' ? 'Right' : 'Left';
  }

  let left: FingerMode = 'athleticRelaxed';
  let right: FingerMode = 'athleticRelaxed';

  if (clip.category === 'block' || clip.category === 'steal') {
    // Open spread fingers when swatting or poking!
    const activeWindow = t >= clip.contactWindow[0] - 0.14 && t <= clip.contactWindow[1] + 0.1;
    if (activeWindow) {
      if (active === 'Both') {
        left = 'openSpread';
        right = 'openSpread';
      } else if (active === 'Left') {
        left = 'openSpread';
      } else {
        right = 'openSpread';
      }
    }
  } else if (clip.category === 'dunk') {
    const isStanding = clip.id.startsWith('standing_');
    const catchT = isStanding ? (clip.footwork?.[0]?.t ?? 0.1) : 0.12;
    if (isStanding && t < catchT) {
      // Open target hands waiting to receive entry pass
      left = 'openSpread';
      right = 'openSpread';
    } else if (t >= catchT && t <= clip.peakTime + 0.03) {
      if (active === 'Both' || (isStanding && t < 0.32)) {
        left = 'ballWrap';
        right = 'ballWrap';
      } else if (active === 'Left') {
        left = 'ballWrap';
      } else {
        right = 'ballWrap';
      }
    }
  } else if (clip.category === 'layup') {
    const isStanding = clip.id.startsWith('standing_');
    const catchT = isStanding ? (clip.footwork?.[0]?.t ?? 0.1) : 0.14;
    if (isStanding && t < catchT) {
      // Open target hands receiving close-range entry pass
      left = 'openSpread';
      right = 'openSpread';
    } else if (t >= catchT && t <= clip.peakTime + 0.02) {
      // Two-hand catch & gather early, then active finishing hand(s) through release
      if (active === 'Both' || t < (isStanding ? 0.32 : 0.34)) {
        left = 'ballWrap';
        right = 'ballWrap';
      } else if (active === 'Left') {
        left = 'ballWrap';
      } else {
        right = 'ballWrap';
      }
    }
  } else if (clip.category === 'jumpshot') {
    // Shot pocket & lift: both hands wrap/cradle ball; right before release guide hand peels off
    if (t <= clip.peakTime + 0.015) {
      let inDribbleBounce = false;
      if (clip.dribbleTrack) {
        for (const seg of clip.dribbleTrack) {
          if (t >= seg.start && t <= seg.end && seg.mode === 'bounce') {
            inDribbleBounce = true;
            const rawSide = seg.fromHand ?? 'Right';
            const side = mirror ? (rawSide === 'Left' ? 'Right' : 'Left') : rawSide;
            if (side === 'Left') left = 'ballWrap';
            else right = 'ballWrap';
            break;
          }
        }
      }
      if (!inDribbleBounce) {
        const isTwoHandPushForm =
          clip.id === 'form_shawn_marion' || clip.id === 'form_tyrese_haliburton';
        if (isTwoHandPushForm || t <= clip.peakTime - 0.06) {
          left = 'ballWrap';
          right = 'ballWrap';
        } else if (active === 'Left') {
          left = 'ballWrap';
        } else {
          right = 'ballWrap';
        }
      }
    }
  } else if (clip.category === 'dribble') {
    // Active dribbling hand wraps/cups ball during palm contact
    if (clip.dribbleTrack) {
      for (const seg of clip.dribbleTrack) {
        if (t >= seg.start && t <= seg.end) {
          const rawSide = seg.mode === 'hand' ? seg.hand : seg.fromHand;
          if (rawSide) {
            const side = mirror ? (rawSide === 'Left' ? 'Right' : 'Left') : rawSide;
            if (side === 'Left') left = 'ballWrap';
            else right = 'ballWrap';
          }
          break;
        }
      }
    }
  }

  return { left, right };
}

interface FootSchedule {
  planted: boolean[];
  /** Fixed ball-of-foot world [x, z] during stance, or swing target */
  ballXZ: [number, number][];
  /** World foot pitch (radians): negative = heel strike (toes up), 0 = flat, positive = toe-off (heel up) */
  footPitch: number[];
  /** World foot yaw (radians): locked to plant orientation during stance so foot never twists or over-stretches */
  footYaw: number[];
  /** World ankle height lift above floor during swing */
  swingLiftY: number[];
  /** Blend weight 0..1 for smooth IK engagement */
  ikWeight: number[];
  events: FootContactEvent[];
}

/**
 * Generates a physically-locked, zero-slide footstep schedule matched to hip velocity
 * (heel strike -> flat -> toe-off) over all grounded segments of a clip.
 */
function buildFootSchedule(
  side: 'Left' | 'Right',
  hipsPos: Vec3Tuple[],
  hipsYaw: number[],
  rawFootPoints: FootPointsWorld[],
  fTakeoff: number | null,
  fLand: number | null,
  totalFrames: number,
  durationSec: number,
  staggerPhase: number,
): FootSchedule {
  const n = totalFrames + 1;
  const planted = new Array<boolean>(n).fill(false);
  const ballXZ: [number, number][] = new Array(n);
  const footPitch = new Array<number>(n).fill(0);
  const footYaw = new Array<number>(n).fill(0);
  const swingLiftY = new Array<number>(n).fill(0);
  const ikWeight = new Array<number>(n).fill(0);
  const events: FootContactEvent[] = [];

  const sideSign = side === 'Left' ? 1 : -1;
  const lateralStance = 0.145 * sideSign;

  // Helper: ideal foot ball-of-foot XZ directly under a given frame's hip socket
  const hipSocketBallXZ = (f: number, fwdOffset = 0.06): [number, number] => {
    const idx = Math.max(0, Math.min(n - 1, f));
    const yaw = hipsYaw[idx];
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    // Local (+lateralStance, +fwdOffset) rotated by yaw around Y
    const wx = hipsPos[idx][0] + lateralStance * cosY + fwdOffset * sinY;
    const wz = hipsPos[idx][2] - lateralStance * sinY + fwdOffset * cosY;
    return [wx, wz];
  };

  // Determine grounded frame ranges
  const groundSegments: [number, number][] = [];
  if (fTakeoff !== null && fLand !== null && fLand > fTakeoff) {
    if (fTakeoff >= 0) groundSegments.push([0, fTakeoff]);
    if (fLand < n) groundSegments.push([fLand, n - 1]);
  } else {
    groundSegments.push([0, n - 1]);
  }

  // Initialize defaults from raw FK
  for (let f = 0; f < n; f++) {
    ballXZ[f] = [rawFootPoints[f].ball[0], rawFootPoints[f].ball[2]];
    footYaw[f] = hipsYaw[f];
  }

  // Schedule non-sliding steps across each grounded segment
  for (let segIdx = 0; segIdx < groundSegments.length; segIdx++) {
    const [segStart, segEnd] = groundSegments[segIdx];
    const isLandingSegment = segIdx > 0;
    const segLen = segEnd - segStart + 1;
    if (segLen <= 0) continue;

    // Slight natural stagger on landing so L & R never hit on the identical frame
    const effectiveStart =
      isLandingSegment && side === 'Right' && segStart + 2 <= segEnd
        ? segStart + 2
        : segStart;

    let cursor = effectiveStart;
    let stepIndex = 0;

    while (cursor <= segEnd) {
      // Determine how long this foot can remain planted without exceeding comfortable reach
      // (~0.20s at a run -> 12-14 frames; longer if stationary)
      const isInitialStagger =
        !isLandingSegment && stepIndex === 0 && staggerPhase > 0;

      // Compute anchor positioned ahead of hips at landing so hips pass over the fixed foot!
      let maxStanceEnd = segEnd;
      // Preview hip travel to choose optimal mid-stance anchor
      let previewEnd = Math.min(segEnd, cursor + (isInitialStagger ? 8 : 15));
      for (let f = cursor; f <= segEnd; f++) {
        const dx = hipsPos[f][0] - hipsPos[cursor][0];
        const dz = hipsPos[f][2] - hipsPos[cursor][2];
        const travel = Math.hypot(dx, dz);
        if (travel > 0.56 && f - cursor >= 7) {
          previewEnd = f;
          break;
        }
        if (f === segEnd) {
          previewEnd = segEnd;
        }
      }

      const midF = Math.round((cursor + previewEnd) * 0.52);
      const anchor = hipSocketBallXZ(midF, isLandingSegment ? 0.08 : 0.07);
      const stanceYaw = hipsYaw[cursor];

      // Verify exact 3D hip-socket-to-ankle reachability (using true FK hip socket!) on every frame
      let stanceEnd = cursor;
      for (let f = cursor; f <= segEnd; f++) {
        const sock = rawFootPoints[f].hip;
        const ankleEst = computeAnkleTargetFromFoot(anchor, 0, 0, stanceYaw);
        const dist3D = Math.hypot(
          ankleEst[0] - sock[0],
          ankleEst[1] - sock[1],
          ankleEst[2] - sock[2],
        );
        // Also check rapid hip spin (> 55 deg yaw twist relative to planted sneaker) -> lift & step!
        const yawTwist = Math.abs(hipsYaw[f] - stanceYaw);

        // Enforce natural ~0.20s running cadence when moving fast
        const elapsed = f - cursor;
        const speedF =
          f > 0
            ? Math.hypot(hipsPos[f][0] - hipsPos[f - 1][0], hipsPos[f][2] - hipsPos[f - 1][2]) / DT
            : 0;
        const hitCadenceLimit =
          !isLandingSegment &&
          speedF > 1.4 &&
          elapsed >= (isInitialStagger ? 7 : 13) &&
          f < segEnd - 6;

        if (((dist3D > 0.875 || yawTwist > 55 * DEG2RAD) && elapsed >= 2) || hitCadenceLimit) {
          break;
        }
        stanceEnd = f;
      }

      // If anchor isn't reachable on cursor frame itself (e.g. tight spin), pull anchor straight under cursor!
      {
        const sock0 = rawFootPoints[cursor].hip;
        const a0 = computeAnkleTargetFromFoot(anchor, 0, 0, stanceYaw);
        if (Math.hypot(a0[0] - sock0[0], a0[1] - sock0[1], a0[2] - sock0[2]) > 0.87) {
          const under = hipSocketBallXZ(cursor, 0.04);
          anchor[0] = under[0];
          anchor[1] = under[1];
          // Recompute stanceEnd for centered anchor
          stanceEnd = cursor;
          for (let f = cursor; f <= segEnd; f++) {
            const sock = rawFootPoints[f].hip;
            const ankleEst = computeAnkleTargetFromFoot(anchor, 0, 0, stanceYaw);
            const dist3D = Math.hypot(
              ankleEst[0] - sock[0],
              ankleEst[1] - sock[1],
              ankleEst[2] - sock[2],
            );
            const yawTwist = Math.abs(hipsYaw[f] - stanceYaw);
            if ((dist3D > 0.875 || yawTwist > 55 * DEG2RAD) && f - cursor >= 2) break;
            stanceEnd = f;
          }
        }
      }

      // If remaining tail after this stance is short, try centering anchor to cover cleanly
      if (segEnd - stanceEnd <= 6 && segEnd - stanceEnd > 0) {
        const midTail = Math.round((cursor + segEnd) * 0.5);
        const tailAnchor = hipSocketBallXZ(midTail, 0.06);
        let ok = true;
        for (let f = cursor; f <= segEnd; f++) {
          const sock = rawFootPoints[f].hip;
          const ankleEst = computeAnkleTargetFromFoot(tailAnchor, 0, 0, stanceYaw);
          if (
            Math.hypot(
              ankleEst[0] - sock[0],
              ankleEst[1] - sock[1],
              ankleEst[2] - sock[2],
            ) > 0.885 ||
            Math.abs(hipsYaw[f] - stanceYaw) > 60 * DEG2RAD
          ) {
            ok = false;
            break;
          }
        }
        if (ok) {
          anchor[0] = tailAnchor[0];
          anchor[1] = tailAnchor[1];
          stanceEnd = segEnd;
        }
      }
      maxStanceEnd = stanceEnd;

      // Record exact plant event (skip trivial frame 0 unless it's a fresh landing)
      if (cursor > 0 || isLandingSegment) {
        events.push({
          type: side === 'Left' ? 'LeftFootPlant' : 'RightFootPlant',
          frame: cursor + 1, // 1-based action frame
          timeSec: cursor * DT,
          normalizedTime: cursor / Math.max(1, totalFrames),
        });
      }

      // Populate planted frames: EXACT fixed anchor + locked stanceYaw + authentic heel-strike -> flat -> toe-off!
      const stanceLen = Math.max(1, maxStanceEnd - cursor);
      for (let f = cursor; f <= maxStanceEnd; f++) {
        planted[f] = true;
        ballXZ[f] = [anchor[0], anchor[1]];
        footYaw[f] = stanceYaw;
        ikWeight[f] = 1.0;

        const u = (f - cursor) / stanceLen;
        const moving =
          f < segEnd &&
          Math.hypot(
            hipsPos[Math.min(segEnd, f + 2)][0] - hipsPos[Math.max(segStart, f - 2)][0],
            hipsPos[Math.min(segEnd, f + 2)][2] - hipsPos[Math.max(segStart, f - 2)][2],
          ) > 0.06;

        let desiredPitch = 0;
        if (u < 0.18 && (cursor > 0 || isLandingSegment)) {
          // Heel strike rolling cleanly down to flat sole
          const k = 1 - u / 0.18;
          desiredPitch = -9.5 * DEG2RAD * k * (moving ? 1 : 0.45);
        } else if (u > 0.78 && (maxStanceEnd < segEnd || (fTakeoff !== null && maxStanceEnd === fTakeoff))) {
          // Toe-off plantarflexion pivoting cleanly around the fixed ball of foot!
          const k = (u - 0.78) / 0.22;
          const smoothK = k * k * (3 - 2 * k);
          desiredPitch = 22 * DEG2RAD * smoothK;
        }
        // Smoothly attenuate toe-off pitch near 2-bone reach limit (prevents 1-frame 22-deg ankle snap!)
        const sock = rawFootPoints[f].hip;
        const aCheck = computeAnkleTargetFromFoot(anchor, 0, desiredPitch, stanceYaw);
        const reachDist = Math.hypot(aCheck[0] - sock[0], aCheck[1] - sock[1], aCheck[2] - sock[2]);
        if (reachDist > 0.855) {
          const margin = Math.max(0, Math.min(1, (0.905 - reachDist) / 0.05));
          const smoothMargin = margin * margin * (3 - 2 * margin);
          desiredPitch *= smoothMargin;
        }
        footPitch[f] = desiredPitch;
      }

      // Record foot lift event if foot lifts off ground
      if (maxStanceEnd < segEnd || (fTakeoff !== null && maxStanceEnd === fTakeoff)) {
        events.push({
          type: side === 'Left' ? 'LeftFootLift' : 'RightFootLift',
          frame: maxStanceEnd + 1,
          timeSec: maxStanceEnd * DT,
          normalizedTime: maxStanceEnd / Math.max(1, totalFrames),
        });
      }

      if (maxStanceEnd >= segEnd) break;

      // Never start a 0-frame or 1-frame swing right before segment end — swing cleanly to segment end instead!
      const rem = segEnd - maxStanceEnd;
      if (rem < 4) {
        const endTarget = hipSocketBallXZ(segEnd, 0.06);
        for (let f = maxStanceEnd + 1; f <= segEnd; f++) {
          const u = (f - maxStanceEnd) / Math.max(1, rem);
          const s = u * u * (3 - 2 * u);
          planted[f] = false;
          ballXZ[f] = [
            anchor[0] + (endTarget[0] - anchor[0]) * s,
            anchor[1] + (endTarget[1] - anchor[1]) * s,
          ];
          swingLiftY[f] = Math.sin(u * Math.PI) * 0.085 + (f === segEnd ? 0.02 : 0);
          footPitch[f] = 14 * (1 - u) * DEG2RAD;
          ikWeight[f] = 1.0;
        }
        break;
      }

      // Schedule crisp parabolic swing arc (>= 4 frames) to next foot plant!
      const swingFrames = Math.min(9, Math.max(4, Math.min(rem - 1, 7)));
      const nextPlantF = Math.min(segEnd, maxStanceEnd + swingFrames);
      const nextMidF = Math.min(segEnd, nextPlantF + 7);
      const nextAnchor = hipSocketBallXZ(nextMidF, 0.08);

      for (let f = maxStanceEnd + 1; f < nextPlantF; f++) {
        const u = (f - maxStanceEnd) / Math.max(1, nextPlantF - maxStanceEnd);
        const s = u * u * (3 - 2 * u);
        planted[f] = false;
        ballXZ[f] = [
          anchor[0] + (nextAnchor[0] - anchor[0]) * s,
          anchor[1] + (nextAnchor[1] - anchor[1]) * s,
        ];
        swingLiftY[f] = Math.sin(u * Math.PI) * 0.125;
        // Toe points slightly down on lift, dorsiflexes before heel-strike
        footPitch[f] = (18 * (1 - u) - 10 * u) * DEG2RAD;
        ikWeight[f] = 1.0;
      }

      cursor = nextPlantF;
      stepIndex++;
    }
  }

  // Smoothly blend foot from toe-off into airborne pose and back into landing plant (zero 1-frame ankle pops!)
  if (fTakeoff !== null && fLand !== null && fLand > fTakeoff) {
    const sideLand = side === 'Right' && fLand + 2 <= totalFrames ? fLand + 2 : fLand;
    const blendLen = Math.min(6, Math.floor((sideLand - fTakeoff) * 0.32));
    const takeoffPitch = footPitch[fTakeoff];
    const landPitch = footPitch[sideLand];
    for (let f = fTakeoff + 1; f < sideLand; f++) {
      planted[f] = false;
      ikWeight[f] = 0;
      const distFromTakeoff = f - fTakeoff;
      const distToLand = sideLand - f;
      if (distFromTakeoff <= blendLen) {
        const u = distFromTakeoff / (blendLen + 1);
        const smoothU = u * u * (3 - 2 * u);
        ikWeight[f] = 1 - smoothU;
        ballXZ[f] = [ballXZ[fTakeoff][0], ballXZ[fTakeoff][1]];
        const rawLift = Math.max(0, rawFootPoints[f].ankle[1] - ANKLE_HEIGHT);
        swingLiftY[f] = rawLift * smoothU + 0.025 * u;
        footPitch[f] = takeoffPitch * (1 - smoothU) + 12 * DEG2RAD * smoothU;
      } else if (distToLand <= blendLen) {
        const u = distToLand / (blendLen + 1);
        const smoothU = u * u * (3 - 2 * u);
        ikWeight[f] = 1 - smoothU;
        ballXZ[f] = [ballXZ[sideLand][0], ballXZ[sideLand][1]];
        const rawLift = Math.max(0, rawFootPoints[f].ankle[1] - ANKLE_HEIGHT);
        swingLiftY[f] = rawLift * smoothU + 0.02 * u;
        footPitch[f] = landPitch * (1 - smoothU);
      }
    }
  }

  // Keep reference to durationSec for future scaling
  void durationSec;

  return { planted, ballXZ, footPitch, footYaw, swingLiftY, ikWeight, events };
}

/**
 * Converts a fixed ball-of-foot ground anchor + world foot pitch/yaw into exact ankle target
 * such that heel-strike, flat stance, and toe-off NEVER drop below y = 0 and NEVER slide!
 */
function computeAnkleTargetFromFoot(
  ballXZ: [number, number],
  liftY: number,
  footPitchRad: number,
  footYawRad: number,
): [number, number, number] {
  _e.set(footPitchRad, footYawRad, 0, 'YXZ');
  _qFootWorld.setFromEuler(_e);

  // Offset from ankle -> ball in world space
  _vStep.set(0, -ANKLE_HEIGHT, BALL_FWD).applyQuaternion(_qFootWorld);
  const ballOffX = _vStep.x;
  const ballOffY = _vStep.y;
  const ballOffZ = _vStep.z;

  // Offset from ankle -> heel in world space
  _vStep.set(0, -ANKLE_HEIGHT, HEEL_BACK).applyQuaternion(_qFootWorld);
  const heelOffY = _vStep.y;

  // Offset from ankle -> toe tip (toe flat when planted!)
  const toeOffY = ballOffY;

  // Place ball at exact fixed (ballXZ[0], yBall, ballXZ[1]) so lowest point of foot sits at y = liftY >= 0
  const lowestRelToAnkle = Math.min(ballOffY, heelOffY, toeOffY, -ANKLE_HEIGHT);
  const ankleY = liftY - lowestRelToAnkle;
  const ankleX = ballXZ[0] - ballOffX;
  const ankleZ = ballXZ[1] - ballOffZ;

  return [ankleX, ankleY, ankleZ];
}

// Pre-allocated FK helpers for exact post-IK palm-grip world position
const _pEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const _pQuat = new THREE.Quaternion();
const _pQuatStep = new THREE.Quaternion();
const _pPos = new THREE.Vector3();
const _pStep = new THREE.Vector3();

/**
 * Computes exact FK world position of the Left or Right hand palm surface or ball-grip center
 * from final physics-solved rootPos + bone rotations (sub-millimeter accuracy).
 */
function computeSolvedHandWorld(
  rootPos: Vec3Tuple,
  rotations: Record<BoneName, Vec3Tuple>,
  side: 'Left' | 'Right',
  includeBallRadiusOffset: boolean,
): Vec3Tuple {
  const rH = rotations.Hips;
  _pEuler.set(rH[0], rH[1], rH[2], 'XYZ');
  _pQuat.setFromEuler(_pEuler);
  _pPos.set(rootPos[0], rootPos[1], rootPos[2]);

  const spineChain: [BoneName, Vec3Tuple][] = [
    ['Spine', [0, 0.13, 0]],
    ['Spine1', [0, 0.16, 0]],
    ['Spine2', [0, 0.17, 0]],
  ];
  for (let i = 0; i < spineChain.length; i++) {
    const [bName, off] = spineChain[i];
    _pStep.set(off[0], off[1], off[2]).applyQuaternion(_pQuat);
    _pPos.add(_pStep);
    const r = rotations[bName];
    _pEuler.set(r[0], r[1], r[2], 'XYZ');
    _pQuatStep.setFromEuler(_pEuler);
    _pQuat.multiply(_pQuatStep);
  }

  const sign = side === 'Left' ? 1 : -1;
  const armChain: [BoneName, Vec3Tuple][] = [
    [`${side}Shoulder`, [0.08 * sign, 0.13, 0]],
    [`${side}Arm`, [0.15 * sign, -0.02, 0]],
    [`${side}ForeArm`, [0, -0.32, 0]],
    [`${side}Hand`, [0, -0.29, 0]],
  ];
  for (let i = 0; i < armChain.length; i++) {
    const [bName, off] = armChain[i];
    _pStep.set(off[0], off[1], off[2]).applyQuaternion(_pQuat);
    _pPos.add(_pStep);
    const r = rotations[bName];
    _pEuler.set(r[0], r[1], r[2], 'XYZ');
    _pQuatStep.setFromEuler(_pEuler);
    _pQuat.multiply(_pQuatStep);
  }

  if (includeBallRadiusOffset) {
    // Ball center sits tangent on the palm & wrapped fingertips
    _pStep.set(0, -0.088, 0.082).applyQuaternion(_pQuat);
  } else {
    // Palm surface center (used for two-hand centered mid-palm grip)
    _pStep.set(0, -0.08, 0.022).applyQuaternion(_pQuat);
  }
  _pPos.add(_pStep);
  return [_pPos.x, _pPos.y, _pPos.z];
}

/**
 * Post-IK sub-millimeter basketball solver for all 10 Standing Dunk & Standing Layup clips:
 *   1. Crisp incoming entry pass arc arriving directly into exact catching mid-palm at tCatch
 *   2. Exact 0.0 cm two-hand mid-palm lock during catch & gather (and through finish on 2H clips)
 *   3. Seamless transfer onto single active palm grip for 1H dunks & 1H layups
 *   4. True rim detonation + gravity drop + hardwood bounce for standing dunks
 *   5. True backboard kiss / high-arc parabolic swish through (0, 3.05, 1.33) for standing layups
 */
function applyStandingFinishBallTrack(
  clip: AnimationClipSpec,
  tuning: TuningOptions,
  solvedFrames: SolvedFrame[],
  rawPoses: EvaluatedPose[],
  durationSec: number,
): void {
  const n = solvedFrames.length;
  const totalFrames = n - 1;
  const isDunk = clip.category === 'dunk';
  const isTwoHand = clip.id.includes('_2h_');
  const isGlassLayup =
    clip.id === 'standing_layup_1h_kiss' || clip.id === 'standing_layup_1h_reverse';
  const activeSide: 'Left' | 'Right' =
    clip.activeHand === 'LeftHand'
      ? tuning.mirror
        ? 'Right'
        : 'Left'
      : tuning.mirror
      ? 'Left'
      : 'Right';

  const catchT = clip.footwork?.[0]?.t ?? 0.1;
  const fCatch = Math.max(2, Math.min(totalFrames - 4, Math.round(catchT * totalFrames)));
  const fPeak = Math.max(fCatch + 4, Math.min(totalFrames - 4, Math.round(clip.peakTime * totalFrames)));

  const midPalms: Vec3Tuple[] = new Array(n);
  const activePalms: Vec3Tuple[] = new Array(n);
  for (let f = 0; f < n; f++) {
    const sf = solvedFrames[f];
    const lp = computeSolvedHandWorld(sf.rootPos, sf.rotations, 'Left', false);
    const rp = computeSolvedHandWorld(sf.rootPos, sf.rotations, 'Right', false);
    midPalms[f] = [(lp[0] + rp[0]) * 0.5, Math.max(0.121, (lp[1] + rp[1]) * 0.5), (lp[2] + rp[2]) * 0.5];
    activePalms[f] = computeSolvedHandWorld(sf.rootPos, sf.rotations, activeSide, true);
  }

  // Entry pass origin (from raw frame 0, mirrored if needed)
  const passStart = rawPoses[0].ballPos;
  const catchTarget = midPalms[fCatch];

  // Transfer window for 1-hand moves: smooth blend from two-hand gather to single-hand palm cuff
  const transferStartT = Math.max(catchT + 0.14, 0.25);
  const transferEndT = Math.min(clip.peakTime - 0.12, 0.37);

  // Compute exact held ball position for every frame up to fPeak
  for (let f = 0; f <= fPeak; f++) {
    const t = f / totalFrames;
    if (f < fCatch) {
      // Crisp incoming entry pass arc arriving dead-center between catching palms
      const u = f / Math.max(1, fCatch);
      const arcLift = 4 * u * (1 - u) * 0.08;
      solvedFrames[f].ballPos = [
        passStart[0] + (catchTarget[0] - passStart[0]) * u,
        Math.max(0.121, passStart[1] + (catchTarget[1] - passStart[1]) * u + arcLift),
        passStart[2] + (catchTarget[2] - passStart[2]) * u,
      ];
    } else if (isTwoHand || t <= transferStartT) {
      solvedFrames[f].ballPos = [midPalms[f][0], midPalms[f][1], midPalms[f][2]];
    } else {
      const rawU = Math.max(
        0,
        Math.min(1, (t - transferStartT) / Math.max(0.04, transferEndT - transferStartT)),
      );
      const s = rawU * rawU * (3 - 2 * rawU);
      const mp = midPalms[f];
      const ap = activePalms[f];
      solvedFrames[f].ballPos = [
        mp[0] + (ap[0] - mp[0]) * s,
        Math.max(0.121, mp[1] + (ap[1] - mp[1]) * s),
        mp[2] + (ap[2] - mp[2]) * s,
      ];
    }
  }

  // Regulation rim target (keeps relative offset when rootMotion is toggled off)
  const rimX = 0;
  const rimY = 3.05;
  const rimZ = tuning.rootMotion ? 1.33 : 0.32;
  const releasePos = solvedFrames[fPeak].ballPos;

  if (isDunk) {
    // Standing Dunk post-slam: 2-frame rim entry -> real gravity drop through net -> crisp floor bounce!
    const rimEntryFrames = 2;
    const vSlamDown = -3.35; // Explosive downward slam velocity through cylinder (m/s)
    const rimDropStartY = rimY;
    // Precompute exact time to hit maple floor (y = 0.121) under gravity
    const dropH = rimDropStartY - 0.121;
    // 0.5*g*t^2 + |vSlamDown|*t - dropH = 0
    const tFloorHit = (-Math.abs(vSlamDown) + Math.sqrt(vSlamDown * vSlamDown + 2 * GRAVITY * dropH)) / GRAVITY;
    const vImpact = Math.abs(vSlamDown) + GRAVITY * tFloorHit;
    const vRebound = vImpact * 0.56; // Realistic basketball court bounce restitution
    const driftX = tuning.mirror ? -0.08 : 0.08;
    const driftZ = clip.id === 'standing_dunk_2h_reverse' ? -0.08 : 0.08;

    for (let f = fPeak + 1; f < n; f++) {
      const df = f - fPeak;
      if (df <= rimEntryFrames) {
        const u = df / rimEntryFrames;
        solvedFrames[f].ballPos = [
          releasePos[0] + (rimX - releasePos[0]) * u,
          releasePos[1] + (rimY - releasePos[1]) * u,
          releasePos[2] + (rimZ - releasePos[2]) * u,
        ];
      } else {
        const tau = (df - rimEntryFrames) * (durationSec / totalFrames);
        if (tau <= tFloorHit) {
          const y = Math.max(0.121, rimDropStartY + vSlamDown * tau - 0.5 * GRAVITY * tau * tau);
          const frac = tau / Math.max(0.05, tFloorHit);
          solvedFrames[f].ballPos = [rimX + driftX * frac * 0.3, y, rimZ + driftZ * frac * 0.3];
        } else {
          const tb = tau - tFloorHit;
          const y = Math.max(0.121, 0.121 + vRebound * tb - 0.5 * GRAVITY * tb * tb);
          const frac = Math.min(1, tb / 0.35);
          solvedFrames[f].ballPos = [
            rimX + driftX * (0.3 + 0.7 * frac),
            y,
            rimZ + driftZ * (0.3 + 0.7 * frac),
          ];
        }
      }
    }
  } else {
    // Standing Layup post-release: seamless launch from exact release palm -> backboard kiss or soft rainbow -> swish!
    const bankT = Math.min(0.86, clip.peakTime + 0.11);
    const swishT = Math.min(0.92, clip.peakTime + 0.22);
    const bankX = tuning.mirror ? 0.1 : -0.1;
    const bankY = 3.24;
    const bankZ = tuning.rootMotion ? 1.5 : rimZ + 0.17;
    const arcBoost =
      clip.id === 'standing_layup_1h_underhand'
        ? 0.56
        : clip.id === 'standing_layup_1h_highext'
        ? 0.34
        : 0.42;

    for (let f = fPeak + 1; f < n; f++) {
      const t = f / totalFrames;
      if (isGlassLayup && t <= bankT) {
        const u = (t - clip.peakTime) / Math.max(0.04, bankT - clip.peakTime);
        const softLift = 4 * u * (1 - u) * 0.14;
        solvedFrames[f].ballPos = [
          releasePos[0] + (bankX - releasePos[0]) * u,
          releasePos[1] + (bankY - releasePos[1]) * u + softLift,
          releasePos[2] + (bankZ - releasePos[2]) * u,
        ];
      } else if (isGlassLayup && t <= swishT) {
        const u = (t - bankT) / Math.max(0.04, swishT - bankT);
        const kissArc = 4 * u * (1 - u) * 0.06;
        solvedFrames[f].ballPos = [
          bankX + (rimX - bankX) * u,
          bankY + (rimY - bankY) * u + kissArc,
          bankZ + (rimZ - bankZ) * u,
        ];
      } else if (!isGlassLayup && t <= swishT) {
        const u = (t - clip.peakTime) / Math.max(0.05, swishT - clip.peakTime);
        const arcLift = 4 * u * (1 - u) * arcBoost;
        solvedFrames[f].ballPos = [
          releasePos[0] + (rimX - releasePos[0]) * u,
          releasePos[1] + (rimY - releasePos[1]) * u + arcLift,
          releasePos[2] + (rimZ - releasePos[2]) * u,
        ];
      } else {
        // Real gravity swish drop through nylon net
        const dtDrop = (t - swishT) * durationSec;
        const y = Math.max(0.121, rimY - 1.45 * dtDrop - 0.5 * GRAVITY * dtDrop * dtDrop);
        solvedFrames[f].ballPos = [rimX, y, rimZ];
      }
    }
  }
}

/**
 * Post-IK sub-millimeter basketball solver for the 5 Signature NBA Shooting Forms:
 *   1. Exact 0.0 cm contact from shot-pocket gather through signature set point onto shooting fingertips
 *   2. Seamless release launch directly from solved shooting palm at clip.peakTime (zero 1-frame pop)
 *   3. Authentic superstar shot-arc trajectory (Jokic moonball, Curry splash rainbow, KD high arc,
 *      Kobe classic 48°, LeBron strong laser arc) dropping dead-center through (0, 3.05, 1.33) + gravity swish
 */
function applyShootingFormBallTrack(
  clip: AnimationClipSpec,
  tuning: TuningOptions,
  solvedFrames: SolvedFrame[],
  durationSec: number,
): void {
  const n = solvedFrames.length;
  const totalFrames = n - 1;
  const shootSide: 'Left' | 'Right' =
    clip.activeHand === 'LeftHand'
      ? tuning.mirror
        ? 'Right'
        : 'Left'
      : tuning.mirror
      ? 'Left'
      : 'Right';
  const guideSide: 'Left' | 'Right' = shootSide === 'Right' ? 'Left' : 'Right';

  const fRelease = Math.max(4, Math.min(totalFrames - 8, Math.round(clip.peakTime * totalFrames)));

  // Form-specific guide-hand peel timing, shot arc height, and rim arrival timing
  const isJokic = clip.id === 'form_nikola_jokic';
  const isCurry = clip.id === 'form_steph_curry';
  const isLeBron = clip.id === 'form_lebron_james';
  const isKD = clip.id === 'form_kevin_durant';
  const isMarion = clip.id === 'form_shawn_marion';
  const isHaliburton = clip.id === 'form_tyrese_haliburton';
  const isBird = clip.id === 'form_larry_bird';
  const isHarden = clip.id === 'form_james_harden';
  const isLaMelo = clip.id === 'form_lamelo_ball';
  const isTwoHandPush = isMarion || isHaliburton;

  const peelWindow = isTwoHandPush
    ? 0.05
    : isLaMelo
    ? 0.14
    : isJokic
    ? 0.11
    : isCurry
    ? 0.13
    : 0.14;
  // During two-hand gather & lift, seat ball cleanly centered between both palms (0.90),
  // then smoothly transfer 100% onto the shooting palm & fingertips as the guide hand peels before release!
  const maxGuideBlend = isTwoHandPush ? 1.0 : 0.9;

  // 1. Exact post-IK palm-locked gather -> lift -> signature set point -> fingertip release
  for (let f = 0; f <= fRelease; f++) {
    const t = f / totalFrames;
    const sf = solvedFrames[f];
    const shootGrip = computeSolvedHandWorld(sf.rootPos, sf.rotations, shootSide, true);
    const shootPalm = computeSolvedHandWorld(sf.rootPos, sf.rotations, shootSide, false);
    const guidePalm = computeSolvedHandWorld(sf.rootPos, sf.rotations, guideSide, false);
    const midPalm: Vec3Tuple = [
      (shootPalm[0] + guidePalm[0]) * 0.5,
      Math.max(0.121, (shootPalm[1] + guidePalm[1]) * 0.5),
      (shootPalm[2] + guidePalm[2]) * 0.5,
    ];

    if (isTwoHandPush) {
      // Shawn Marion & Haliburton push cleanly with BOTH hands centered right up to release!
      const pushZOff = isMarion ? 0.036 : 0.032;
      sf.ballPos = [
        midPalm[0],
        Math.max(0.121, midPalm[1] + 0.022),
        midPalm[2] + pushZOff,
      ];
    } else {
      // Smoothly blend from centered two-hand palm hold -> exact shooting-hand fingertip grip right before release
      const peelRaw = Math.max(0, Math.min(1, (clip.peakTime - t) / peelWindow));
      const peelSmooth = peelRaw * peelRaw * (3 - 2 * peelRaw);
      const guideW = peelSmooth * maxGuideBlend;

      sf.ballPos = [
        shootGrip[0] * (1 - guideW) + midPalm[0] * guideW,
        Math.max(0.121, shootGrip[1] * (1 - guideW) + midPalm[1] * guideW + 0.022 * (1 - peelSmooth)),
        shootGrip[2] * (1 - guideW) + midPalm[2] * guideW,
      ];
    }
  }

  // 2. Seamless ballistic shot arc from exact solved release point straight into (0, 3.05, 1.33)
  const rimX = 0;
  const rimY = 3.05;
  const rimZ = tuning.rootMotion ? 1.33 : 2.95;
  const swishT =
    isCurry || isHaliburton || isLaMelo
      ? 0.86
      : isMarion
      ? 0.87
      : isJokic
      ? 0.9
      : 0.88;
  const arcBoost = isJokic
    ? 1.62 // Unmistakable Sombor skyscraper moonball!
    : isCurry
    ? 1.4 // Signature high-arc splash rainbow!
    : isHarden
    ? 1.36 // Classic southpaw high rainbow
    : isBird
    ? 1.32 // Classic 80s Legend towering rainbow
    : isHaliburton
    ? 1.28 // Quick high push-sling rainbow
    : isKD
    ? 1.24 // Towering unblockable high release arc
    : isLaMelo
    ? 1.24 // Rapid deep-range whip arc
    : isMarion
    ? 1.14 // Surprising Matrix chest-flick rainbow!
    : isLeBron
    ? 0.94 // Stronger, flatter power laser arc
    : 1.15; // Classic Kobe pure 48-degree arc

  const releasePos = solvedFrames[fRelease].ballPos;

  for (let f = fRelease + 1; f < n; f++) {
    const t = f / totalFrames;
    if (t <= swishT) {
      const s = Math.max(0, Math.min(1, (t - clip.peakTime) / Math.max(0.06, swishT - clip.peakTime)));
      const arcLift = 4 * s * (1 - s) * arcBoost;
      solvedFrames[f].ballPos = [
        releasePos[0] + (rimX - releasePos[0]) * s,
        Math.max(0.121, releasePos[1] + (rimY - releasePos[1]) * s + arcLift),
        releasePos[2] + (rimZ - releasePos[2]) * s,
      ];
    } else {
      // Crisp real-gravity swish drop through nylon net
      const dtDrop = (t - swishT) * durationSec;
      const y = Math.max(0.121, rimY - 1.6 * dtDrop - 0.5 * GRAVITY * dtDrop * dtDrop);
      solvedFrames[f].ballPos = [rimX, y, rimZ];
    }
  }
}

// Deterministic cache keyed by (clipId + tuning)
const solvedTrackCache = new Map<string, SolvedClipTrack>();

function makeCacheKey(clip: AnimationClipSpec, tuning: TuningOptions): string {
  return `${clip.id}|rm:${tuning.rootMotion ? 1 : 0}|m:${tuning.mirror ? 1 : 0}|e:${tuning.explosiveness.toFixed(2)}`;
}

/**
 * Solves and caches a complete 60 FPS physics-verified, zero-slide IK animation track
 * and computes its exact quantitative QA audit report.
 */
export function getSolvedClipTrack(
  clip: AnimationClipSpec,
  tuning: TuningOptions,
  rawEvaluator: RawPoseEvaluator,
): SolvedClipTrack {
  const key = makeCacheKey(clip, tuning);
  const cached = solvedTrackCache.get(key);
  if (cached) return cached;

  const totalFrames = Math.max(18, Math.round(clip.durationSec * SOLVE_FPS));
  const durationSec = totalFrames * DT;
  const n = totalFrames + 1;

  // 1. Sample raw authored poses across all 60 FPS frames
  const rawPoses: EvaluatedPose[] = new Array(n);
  const hipsX = new Array<number>(n);
  const hipsY = new Array<number>(n);
  const hipsZ = new Array<number>(n);
  const hipsYaw = new Array<number>(n);

  for (let f = 0; f < n; f++) {
    const t = f / totalFrames;
    const p = rawEvaluator(clip, t, tuning);
    rawPoses[f] = p;
    hipsX[f] = p.rootPos[0];
    hipsY[f] = p.rootPos[1];
    hipsZ[f] = p.rootPos[2];
    hipsYaw[f] = p.rotations.Hips[1];
  }

  // 2. Real Projectile Jump Physics (g = 9.81 m/s^2, exact rise h = 0.5*g*t_rise^2)
  const isJumpClip =
    clip.category === 'dunk' ||
    clip.category === 'layup' ||
    clip.category === 'block' ||
    clip.category === 'jumpshot' ||
    clip.verticalApexCm >= 12;

  let fTakeoff: number | null = null;
  let fLand: number | null = null;
  let jumpRiseM = 0;
  let yTakeoffTarget = 0.94;
  let yLandTarget = 0.92;

  if (isJumpClip) {
    // Clamp jump hip rise to strict realistic NBA physics bounds:
    // Jump Shots: 0.38 - 0.56 m | Blocks & Layups: 0.42 - 0.68 m | Dunks: 0.74 - 0.86 m | Step-back hop: 0.12 - 0.16 m
    const rawApexM = (clip.verticalApexCm / 100) * tuning.explosiveness;
    if (clip.category === 'dunk') {
      jumpRiseM = Math.max(0.74, Math.min(0.86, rawApexM * 0.88));
    } else if (clip.id.startsWith('form_')) {
      // Signature Shooting Forms preserve true player-specific jump elevation (24cm Jokic -> 60cm Kobe!)
      jumpRiseM = Math.max(0.22, Math.min(0.64, rawApexM));
    } else if (clip.category === 'jumpshot') {
      jumpRiseM = Math.max(0.38, Math.min(0.56, rawApexM * 0.9));
    } else if (clip.category === 'layup' || clip.category === 'block') {
      jumpRiseM = Math.max(0.42, Math.min(0.66, rawApexM * 0.7));
    } else {
      jumpRiseM = Math.max(0.11, Math.min(0.18, rawApexM));
    }

    // Reserve >= 0.24s pre-takeoff ramp AND >= 0.24s landing absorption + recovery so velocity stays smooth!
    const minApproachSec = Math.min(0.26, durationSec * 0.2);
    const minLandTailSec = 0.25;
    const maxAvailAirSec = Math.max(0.28, durationSec - minApproachSec - minLandTailSec);
    const maxPhysRiseM = (GRAVITY * Math.pow(maxAvailAirSec * 0.5, 2)) / 2;
    if (jumpRiseM > maxPhysRiseM) {
      jumpRiseM = Math.max(0.12, maxPhysRiseM * 0.94);
    }

    const tRiseSec = Math.sqrt((2 * jumpRiseM) / GRAVITY);
    yTakeoffTarget = 0.93;
    yLandTarget = 0.93;
    const tFallSec = tRiseSec;

    // One-motion quick shooters release slightly on the way up; two-motion Kobe hangs & releases right past apex!
    const apexOffsetSec =
      clip.id === 'form_steph_curry' ||
      clip.id === 'form_shawn_marion' ||
      clip.id === 'form_tyrese_haliburton'
        ? 0.025
        : clip.id === 'form_lamelo_ball'
        ? 0.03
        : clip.id === 'form_james_harden'
        ? 0.015
        : clip.id === 'form_kobe_bryant'
        ? -0.055
        : 0;
    let tPeakSec = clip.peakTime * durationSec + apexOffsetSec;
    tPeakSec = Math.max(
      minApproachSec + tRiseSec,
      Math.min(durationSec - minLandTailSec - tFallSec, tPeakSec),
    );

    const tTakeoffSec = tPeakSec - tRiseSec;
    const tLandSec = tPeakSec + tFallSec;

    fTakeoff = Math.max(8, Math.round(tTakeoffSec * SOLVE_FPS));
    fLand = Math.min(totalFrames - 13, Math.floor(tLandSec * SOLVE_FPS));
    // Ensure symmetric even half-air frame count & dunk rise <= 0.89m
    if (clip.category === 'dunk' && fLand - fTakeoff > 50) {
      fLand = fTakeoff + 50; // 0.833s hang -> rise = 0.852m exact!
    }

    // Recompute exact continuous tTakeoff, tLand, and exact h from integer frame boundaries
    const exactTakeoffSec = fTakeoff * DT;
    const exactLandSec = fLand * DT;
    const exactAirSec = exactLandSec - exactTakeoffSec;
    const exactHalfAir = exactAirSec * 0.5;
    const exactRiseH = 0.5 * GRAVITY * exactHalfAir * exactHalfAir;
    const vTakeoff = GRAVITY * exactHalfAir; // === sqrt(2 * g * exactRiseH)
    jumpRiseM = exactRiseH;

    // A) Pre-takeoff squat & smooth C1 takeoff ramp (minimum 0.22s -> ultra-smooth velocity ramp!)
    const rampFrames = Math.min(fTakeoff, Math.max(13, Math.round(0.24 * SOLVE_FPS)));
    const fSquat = Math.max(0, fTakeoff - rampFrames);
    const ySquat = Math.max(0.72, Math.min(0.80, hipsY[fSquat]));

    for (let f = 0; f <= fSquat; f++) {
      hipsY[f] = Math.max(0.72, Math.min(0.90, hipsY[f]));
    }
    if (fSquat > 0) {
      const fBlendStart = fSquat <= 10 ? 0 : Math.max(0, fSquat - 10);
      const blendLen = Math.max(1, fSquat - fBlendStart);
      const maxDrop = blendLen * DT * 1.1; // Cap approach squat velocity so delta-v never spikes!
      const yStart = Math.max(ySquat - maxDrop, Math.min(ySquat + maxDrop, hipsY[fBlendStart]));
      for (let f = fBlendStart; f <= fSquat; f++) {
        const u = (f - fBlendStart) / blendLen;
        hipsY[f] = cubicHermite(yStart, 0, ySquat, 0, u);
      }
      smoothSeries(hipsY, 4, 0, fSquat);
    } else {
      hipsY[0] = ySquat;
    }

    // Smooth C1 Hermite acceleration ramp from (ySquat, v=0) -> (yTakeoffTarget, v=vTakeoff)
    const rampDur = (fTakeoff - fSquat) * DT;
    for (let f = fSquat; f <= fTakeoff; f++) {
      const u = (f - fSquat) / Math.max(1, fTakeoff - fSquat);
      hipsY[f] = cubicHermite(ySquat, 0, yTakeoffTarget, vTakeoff * rampDur, u);
    }

    // B) True Freefall Parabola across [fTakeoff .. fLand] — ZERO hovering!
    for (let f = fTakeoff; f <= fLand; f++) {
      const tau = (f - fTakeoff) * DT;
      hipsY[f] = yTakeoffTarget + vTakeoff * tau - 0.5 * GRAVITY * tau * tau;
    }

    // C) Smooth C1 Landing Absorption over 0.18-0.23s through knees & hips (never 1-frame drop!)
    const tailAvail = totalFrames - fLand;
    const absorbFrames = Math.min(tailAvail, Math.max(10, Math.min(13, Math.round(0.2 * SOLVE_FPS))));
    const fCushion = fLand + absorbFrames;
    const absorbDur = absorbFrames * DT;
    const yCushion = Math.max(0.66, yLandTarget - Math.min(0.24, 0.14 + exactRiseH * 0.11));

    for (let f = fLand; f <= fCushion; f++) {
      const u = (f - fLand) / Math.max(1, absorbFrames);
      hipsY[f] = cubicHermite(yLandTarget, -vTakeoff * absorbDur, yCushion, 0, u);
    }

    // Smooth recovery rise only when sufficient recovery frames remain (>= 4 frames), bounded in velocity
    const recoveryFrames = totalFrames - fCushion;
    if (recoveryFrames >= 4) {
      const maxRise = Math.min(0.18, recoveryFrames * DT * 0.9);
      const yExit = Math.min(yCushion + maxRise, Math.max(0.82, rawPoses[totalFrames].rootPos[1]));
      for (let f = fCushion; f <= totalFrames; f++) {
        const u = (f - fCushion) / recoveryFrames;
        hipsY[f] = cubicHermite(yCushion, 0, yExit, 0, u);
      }
    } else {
      for (let f = fCushion + 1; f <= totalFrames; f++) {
        hipsY[f] = yCushion;
      }
    }

    // D) Ballistic horizontal momentum during flight + C1 velocity match into takeoff!
    if (tuning.rootMotion) {
      const xTakeoff = hipsX[fTakeoff];
      const zTakeoff = hipsZ[fTakeoff];
      const xLand = hipsX[fLand];
      const zLand = hipsZ[fLand];
      const vxFlight = (xLand - xTakeoff) / Math.max(DT, exactAirSec);
      const vzFlight = (zLand - zTakeoff) / Math.max(DT, exactAirSec);

      // Smooth C1 horizontal approach into takeoff velocity over pre-takeoff window
      const hBlendStart = fTakeoff <= 18 ? 0 : Math.max(0, fTakeoff - 14);
      const hBlendDur = (fTakeoff - hBlendStart) * DT;
      const vxEntry =
        hBlendStart > 0 ? (hipsX[hBlendStart] - hipsX[hBlendStart - 1]) / DT : vxFlight * 0.65;
      const vzEntry =
        hBlendStart > 0 ? (hipsZ[hBlendStart] - hipsZ[hBlendStart - 1]) / DT : vzFlight * 0.65;
      const xStart = hipsX[hBlendStart];
      const zStart = hipsZ[hBlendStart];
      for (let f = hBlendStart; f <= fTakeoff; f++) {
        const u = (f - hBlendStart) / Math.max(1, fTakeoff - hBlendStart);
        hipsX[f] = cubicHermite(xStart, vxEntry * hBlendDur, xTakeoff, vxFlight * hBlendDur, u);
        hipsZ[f] = cubicHermite(zStart, vzEntry * hBlendDur, zTakeoff, vzFlight * hBlendDur, u);
      }
      smoothSeries(hipsX, 7, 0, hBlendStart);
      smoothSeries(hipsZ, 7, 0, hBlendStart);

      // Constant ballistic velocity across airborne frames
      for (let f = fTakeoff; f <= fLand; f++) {
        const u = (f - fTakeoff) / Math.max(1, fLand - fTakeoff);
        hipsX[f] = xTakeoff + (xLand - xTakeoff) * u;
        hipsZ[f] = zTakeoff + (zLand - zTakeoff) * u;
      }

      // Smoothly decelerate horizontal landing momentum over cushion window
      const xEnd = xLand + vxFlight * absorbDur * 0.48;
      const zEnd = zLand + vzFlight * absorbDur * 0.48;
      for (let f = fLand; f <= fCushion; f++) {
        const u = (f - fLand) / Math.max(1, absorbFrames);
        hipsX[f] = cubicHermite(xLand, vxFlight * absorbDur, xEnd, 0, u);
        hipsZ[f] = cubicHermite(zLand, vzFlight * absorbDur, zEnd, 0, u);
      }
      for (let f = fCushion + 1; f <= totalFrames; f++) {
        hipsX[f] = xEnd;
        hipsZ[f] = zEnd;
      }
    }
  } else {
    // Grounded clips (Dribbling & Steals): keep hips in athletic reachable crouch & smooth velocity!
    for (let f = 0; f < n; f++) {
      hipsY[f] = Math.max(0.71, Math.min(0.94, hipsY[f]));
    }
    smoothSeries(hipsY, 4);
    if (tuning.rootMotion) {
      smoothSeries(hipsX, 5);
      smoothSeries(hipsZ, 5);
    }
  }

  // Assemble smoothed hip positions
  const hipsPos: Vec3Tuple[] = new Array(n);
  for (let f = 0; f < n; f++) {
    hipsPos[f] = [hipsX[f], hipsY[f], hipsZ[f]];
  }

  // 3. Apply torso/head athletic constraints, L/R asymmetry, and compute raw FK foot tracks
  const solvedRotations: Record<BoneName, Vec3Tuple>[] = new Array(n);
  const rawLeftFK: FootPointsWorld[] = new Array(n);
  const rawRightFK: FootPointsWorld[] = new Array(n);

  for (let f = 0; f < n; f++) {
    const t = f / totalFrames;
    const isAir = fTakeoff !== null && fLand !== null && f > fTakeoff && f < fLand;
    const rots = {} as Record<BoneName, Vec3Tuple>;
    for (let b = 0; b < BONE_DEFS.length; b++) {
      const bName = BONE_DEFS[b].name;
      const src = rawPoses[f].rotations[bName];
      rots[bName] = [src[0], src[1], src[2]];
    }
    enforceAthleticPostureAndAsymmetry(rots, clip, t, isAir);
    solvedRotations[f] = rots;
    rawLeftFK[f] = computeFootPointsFK(hipsPos[f], rots, 'Left');
    rawRightFK[f] = computeFootPointsFK(hipsPos[f], rots, 'Right');
  }

  // 4. Build Zero-Slide Ground Contact Schedules (Left & Right staggered naturally!)
  const leftSched = buildFootSchedule(
    'Left',
    hipsPos,
    hipsYaw,
    rawLeftFK,
    fTakeoff,
    fLand,
    totalFrames,
    durationSec,
    0,
  );
  const rightSched = buildFootSchedule(
    'Right',
    hipsPos,
    hipsYaw,
    rawRightFK,
    fTakeoff,
    fLand,
    totalFrames,
    durationSec,
    1,
  );

  // 5. Run Exact Analytical 2-Bone Leg IK + Floor Safety Guarantee (y >= 0.000m)
  const solvedFrames: SolvedFrame[] = new Array(n);
  for (let f = 0; f < n; f++) {
    const t = f / totalFrames;
    const rots = solvedRotations[f];

    // Solve Left Leg IK when weight > 0
    if (leftSched.ikWeight[f] > 0.001) {
      const w = leftSched.ikWeight[f];
      const fYawL = leftSched.footYaw[f];
      const targetAnkle = computeAnkleTargetFromFoot(
        leftSched.ballXZ[f],
        leftSched.swingLiftY[f],
        leftSched.footPitch[f],
        fYawL,
      );
      if (w >= 0.999) {
        solveAnalyticalLegIK(
          hipsPos[f],
          rots,
          'Left',
          targetAnkle,
          leftSched.footPitch[f],
          fYawL,
          leftSched.planted[f],
        );
      } else {
        const rawFootL: Vec3Tuple = [rots.LeftFoot[0], rots.LeftFoot[1], rots.LeftFoot[2]];
        const rawToeL: Vec3Tuple = [rots.LeftToeBase[0], rots.LeftToeBase[1], rots.LeftToeBase[2]];
        const fkA = rawLeftFK[f].ankle;
        const blendedAnkle: [number, number, number] = [
          fkA[0] + (targetAnkle[0] - fkA[0]) * w,
          Math.max(ANKLE_HEIGHT, fkA[1] + (targetAnkle[1] - fkA[1]) * w),
          fkA[2] + (targetAnkle[2] - fkA[2]) * w,
        ];
        solveAnalyticalLegIK(
          hipsPos[f],
          rots,
          'Left',
          blendedAnkle,
          leftSched.footPitch[f],
          fYawL,
          false,
        );
        rots.LeftFoot = [
          rawFootL[0] + (rots.LeftFoot[0] - rawFootL[0]) * w,
          rawFootL[1] + (rots.LeftFoot[1] - rawFootL[1]) * w,
          rawFootL[2] + (rots.LeftFoot[2] - rawFootL[2]) * w,
        ];
        rots.LeftToeBase = [
          rawToeL[0] + (rots.LeftToeBase[0] - rawToeL[0]) * w,
          rawToeL[1] + (rots.LeftToeBase[1] - rawToeL[1]) * w,
          rawToeL[2] + (rots.LeftToeBase[2] - rawToeL[2]) * w,
        ];
      }
    }

    // Solve Right Leg IK when weight > 0
    if (rightSched.ikWeight[f] > 0.001) {
      const w = rightSched.ikWeight[f];
      const fYawR = rightSched.footYaw[f];
      const targetAnkle = computeAnkleTargetFromFoot(
        rightSched.ballXZ[f],
        rightSched.swingLiftY[f],
        rightSched.footPitch[f],
        fYawR,
      );
      if (w >= 0.999) {
        solveAnalyticalLegIK(
          hipsPos[f],
          rots,
          'Right',
          targetAnkle,
          rightSched.footPitch[f],
          fYawR,
          rightSched.planted[f],
        );
      } else {
        const rawFootR: Vec3Tuple = [rots.RightFoot[0], rots.RightFoot[1], rots.RightFoot[2]];
        const rawToeR: Vec3Tuple = [rots.RightToeBase[0], rots.RightToeBase[1], rots.RightToeBase[2]];
        const fkA = rawRightFK[f].ankle;
        const blendedAnkle: [number, number, number] = [
          fkA[0] + (targetAnkle[0] - fkA[0]) * w,
          Math.max(ANKLE_HEIGHT, fkA[1] + (targetAnkle[1] - fkA[1]) * w),
          fkA[2] + (targetAnkle[2] - fkA[2]) * w,
        ];
        solveAnalyticalLegIK(
          hipsPos[f],
          rots,
          'Right',
          blendedAnkle,
          rightSched.footPitch[f],
          fYawR,
          false,
        );
        rots.RightFoot = [
          rawFootR[0] + (rots.RightFoot[0] - rawFootR[0]) * w,
          rawFootR[1] + (rots.RightFoot[1] - rawFootR[1]) * w,
          rawFootR[2] + (rots.RightFoot[2] - rawFootR[2]) * w,
        ];
        rots.RightToeBase = [
          rawToeR[0] + (rots.RightToeBase[0] - rawToeR[0]) * w,
          rawToeR[1] + (rots.RightToeBase[1] - rawToeR[1]) * w,
          rawToeR[2] + (rots.RightToeBase[2] - rawToeR[2]) * w,
        ];
      }
    }

    // Final strict floor guard (y >= 0.000m on every part of both feet!)
    for (let guardPass = 0; guardPass < 2; guardPass++) {
      const chkL = computeFootPointsFK(hipsPos[f], rots, 'Left');
      if (chkL.minY < 0.0) {
        const lifted: [number, number, number] = [
          chkL.ankle[0],
          chkL.ankle[1] - chkL.minY + 0.004,
          chkL.ankle[2],
        ];
        const safePitchL = leftSched.planted[f] || guardPass === 0 ? leftSched.footPitch[f] : 0;
        solveAnalyticalLegIK(hipsPos[f], rots, 'Left', lifted, safePitchL, leftSched.footYaw[f], leftSched.planted[f]);
      }
      const chkR = computeFootPointsFK(hipsPos[f], rots, 'Right');
      if (chkR.minY < 0.0) {
        const lifted: [number, number, number] = [
          chkR.ankle[0],
          chkR.ankle[1] - chkR.minY + 0.004,
          chkR.ankle[2],
        ];
        const safePitchR = rightSched.planted[f] || guardPass === 0 ? rightSched.footPitch[f] : 0;
        solveAnalyticalLegIK(hipsPos[f], rots, 'Right', lifted, safePitchR, rightSched.footYaw[f], rightSched.planted[f]);
      }
    }

    // Sync basketball delta smoothly with any hip vertical/horizontal adjustment
    // (For jumpshots, smoothly decouple ball after release so shot arc flies straight into the rim!)
    const rawP = rawPoses[f];
    const deltaX = hipsPos[f][0] - rawP.rootPos[0];
    const deltaY = hipsPos[f][1] - rawP.rootPos[1];
    const deltaZ = hipsPos[f][2] - rawP.rootPos[2];
    const ballOnFloor =
      (clip.category === 'dribble' || clip.category === 'jumpshot') &&
      rawP.ballPos[1] <= 0.14;
    const syncWeight =
      (clip.category === 'jumpshot' || clip.id.startsWith('standing_layup_')) &&
      t > clip.peakTime
        ? Math.max(0, 1 - (t - clip.peakTime) / 0.06)
        : 1.0;
    const ballPos: Vec3Tuple = [
      rawP.ballPos[0] + deltaX * syncWeight,
      ballOnFloor ? 0.121 : Math.max(0.121, rawP.ballPos[1] + deltaY * syncWeight),
      rawP.ballPos[2] + deltaZ * syncWeight,
    ];

    const fingers = resolveFingerModes(clip, t, tuning.mirror);

    solvedFrames[f] = {
      rootPos: [hipsPos[f][0], hipsPos[f][1], hipsPos[f][2]],
      rotations: rots,
      ballPos,
      ballSpin: rawP.ballSpin,
      leftPlanted: leftSched.planted[f],
      rightPlanted: rightSched.planted[f],
      leftFingerMode: fingers.left,
      rightFingerMode: fingers.right,
      leftFootAnchor: leftSched.planted[f] ? leftSched.ballXZ[f] : null,
      rightFootAnchor: rightSched.planted[f] ? rightSched.ballXZ[f] : null,
    };
  }

  // 5b. Post-IK exact palm-locked entry pass, gather, and rim/glass ballistics for Standing Finishes & Shooting Forms
  if (clip.id.startsWith('standing_')) {
    applyStandingFinishBallTrack(clip, tuning, solvedFrames, rawPoses, durationSec);
  } else if (clip.id.startsWith('form_')) {
    applyShootingFormBallTrack(clip, tuning, solvedFrames, durationSec);
  }

  // 6. Quantitative Independent FK Self-Check Audit across every single frame!
  let maxSlideM = 0;
  let lowestFootY = Infinity;
  let maxSpineFoldDeg = 0;

  let prevLeftAnchor: [number, number] | null = null;
  let prevRightAnchor: [number, number] | null = null;

  for (let f = 0; f < n; f++) {
    const sf = solvedFrames[f];
    const fkL = computeFootPointsFK(sf.rootPos, sf.rotations, 'Left');
    const fkR = computeFootPointsFK(sf.rootPos, sf.rotations, 'Right');

    lowestFootY = Math.min(lowestFootY, fkL.minY, fkR.minY);

    if (sf.leftPlanted) {
      if (prevLeftAnchor) {
        const slide = Math.hypot(fkL.ball[0] - prevLeftAnchor[0], fkL.ball[2] - prevLeftAnchor[1]);
        if (slide > maxSlideM) maxSlideM = slide;
      } else {
        prevLeftAnchor = [fkL.ball[0], fkL.ball[2]];
      }
    } else {
      prevLeftAnchor = null;
    }

    if (sf.rightPlanted) {
      if (prevRightAnchor) {
        const slide = Math.hypot(fkR.ball[0] - prevRightAnchor[0], fkR.ball[2] - prevRightAnchor[1]);
        if (slide > maxSlideM) maxSlideM = slide;
      } else {
        prevRightAnchor = [fkR.ball[0], fkR.ball[2]];
      }
    } else {
      prevRightAnchor = null;
    }

    const foldDeg =
      (sf.rotations.Spine[0] + sf.rotations.Spine1[0] + sf.rotations.Spine2[0]) * RAD2DEG;
    if (foldDeg > maxSpineFoldDeg) maxSpineFoldDeg = foldDeg;
  }

  // Compute exact frame-to-frame hip speed change (m/s per 60fps frame)
  let maxHipSpeedDeltaMps = 0;
  let prevSpeed = -1;
  for (let f = 1; f < n; f++) {
    const a = solvedFrames[f - 1].rootPos;
    const b = solvedFrames[f].rootPos;
    const vx = (b[0] - a[0]) / DT;
    const vy = (b[1] - a[1]) / DT;
    const vz = (b[2] - a[2]) / DT;
    const spd = Math.hypot(vx, vy, vz);
    if (prevSpeed >= 0) {
      const delta = Math.abs(spd - prevSpeed);
      if (delta > maxHipSpeedDeltaMps) maxHipSpeedDeltaMps = delta;
    }
    prevSpeed = spd;
  }

  // Verify jump rise vs hang time formula directly on solved frames
  let measuredRiseM = 0;
  let measuredRiseTimeSec = 0;
  let formulaRiseTimeSec = 0;
  let measuredHangTimeSec = 0;
  let formulaHangTimeSec = 0;
  let hangTimeErrorMs = 0;

  if (fTakeoff !== null && fLand !== null && fLand > fTakeoff) {
    let peakF = fTakeoff;
    let peakY = solvedFrames[fTakeoff].rootPos[1];
    for (let f = fTakeoff; f <= fLand; f++) {
      if (solvedFrames[f].rootPos[1] > peakY) {
        peakY = solvedFrames[f].rootPos[1];
        peakF = f;
      }
    }
    const yStart = solvedFrames[fTakeoff].rootPos[1];
    const yEnd = solvedFrames[fLand].rootPos[1];
    measuredRiseM = Math.max(0, peakY - yStart);
    const fallH = Math.max(0, peakY - yEnd);
    measuredRiseTimeSec = (peakF - fTakeoff) * DT;
    formulaRiseTimeSec = Math.sqrt((2 * measuredRiseM) / GRAVITY);
    measuredHangTimeSec = (fLand - fTakeoff) * DT;
    formulaHangTimeSec =
      Math.sqrt((2 * measuredRiseM) / GRAVITY) + Math.sqrt((2 * fallH) / GRAVITY);
    hangTimeErrorMs = Math.abs(measuredHangTimeSec - formulaHangTimeSec) * 1000;
  }

  const footEvents = [...leftSched.events, ...rightSched.events].sort(
    (a, b) => a.frame - b.frame,
  );

  const maxPlantedFootSlideCm = Number((maxSlideM * 100).toFixed(3));
  const lowestFootHeightCm = Number((Math.max(0, lowestFootY) * 100).toFixed(3));
  const rawLowestOk = lowestFootY >= -0.0005;

  const passed =
    maxPlantedFootSlideCm < 1.0 &&
    rawLowestOk &&
    (!isJumpClip || hangTimeErrorMs <= 18.0) &&
    maxSpineFoldDeg <= 45.5;

  const audit: ClipPhysicsAudit = {
    clipId: clip.id,
    blenderName: clip.blenderName,
    title: clip.title,
    category: clip.category,
    durationSec,
    totalFrames,
    maxPlantedFootSlideCm,
    lowestFootHeightCm,
    hasJump: isJumpClip && jumpRiseM > 0.05,
    jumpRiseM: Number(measuredRiseM.toFixed(3)),
    measuredRiseTimeSec: Number(measuredRiseTimeSec.toFixed(3)),
    formulaRiseTimeSec: Number(formulaRiseTimeSec.toFixed(3)),
    measuredHangTimeSec: Number(measuredHangTimeSec.toFixed(3)),
    formulaHangTimeSec: Number(formulaHangTimeSec.toFixed(3)),
    hangTimeErrorMs: Number(hangTimeErrorMs.toFixed(1)),
    takeoffFrame: fTakeoff !== null ? fTakeoff + 1 : null,
    landFrame: fLand !== null ? fLand + 1 : null,
    maxHipSpeedDeltaMps: Number(maxHipSpeedDeltaMps.toFixed(3)),
    maxSpineFoldDeg: Number(maxSpineFoldDeg.toFixed(1)),
    footEvents,
    passed,
  };

  const track: SolvedClipTrack = { frames: solvedFrames, durationSec, audit };
  solvedTrackCache.set(key, track);
  return track;
}

/**
 * Samples a cached physics-solved track at any continuous normalized time t in [0, 1]
 * using smooth frame-to-frame interpolation for butter-smooth 3D playback & exports.
 */
export function sampleSolvedTrackPose(
  track: SolvedClipTrack,
  clip: AnimationClipSpec,
  normalizedTime: number,
): EvaluatedPose {
  const t = Math.max(0, Math.min(1, normalizedTime));
  const frames = track.frames;
  const maxIdx = frames.length - 1;
  const fFloat = t * maxIdx;
  const f0 = Math.floor(fFloat);
  const f1 = Math.min(maxIdx, f0 + 1);
  const alpha = fFloat - f0;

  const a = frames[f0];
  const b = frames[f1];

  const rootPos: Vec3Tuple = [
    a.rootPos[0] + (b.rootPos[0] - a.rootPos[0]) * alpha,
    a.rootPos[1] + (b.rootPos[1] - a.rootPos[1]) * alpha,
    a.rootPos[2] + (b.rootPos[2] - a.rootPos[2]) * alpha,
  ];

  const rotations = {} as Record<BoneName, Vec3Tuple>;
  for (let i = 0; i < BONE_DEFS.length; i++) {
    const name = BONE_DEFS[i].name;
    const ra = a.rotations[name];
    const rb = b.rotations[name];
    rotations[name] = [
      ra[0] + (rb[0] - ra[0]) * alpha,
      ra[1] + (rb[1] - ra[1]) * alpha,
      ra[2] + (rb[2] - ra[2]) * alpha,
    ];
  }

  const ballPos: Vec3Tuple = [
    a.ballPos[0] + (b.ballPos[0] - a.ballPos[0]) * alpha,
    Math.max(0.121, a.ballPos[1] + (b.ballPos[1] - a.ballPos[1]) * alpha),
    a.ballPos[2] + (b.ballPos[2] - a.ballPos[2]) * alpha,
  ];
  const ballSpin = a.ballSpin + (b.ballSpin - a.ballSpin) * alpha;

  const inContactWindow = t >= clip.contactWindow[0] && t <= clip.contactWindow[1];
  let activePhase = clip.phases[clip.phases.length - 1];
  for (const phase of clip.phases) {
    if (t >= phase.start && t <= phase.end) {
      activePhase = phase;
      break;
    }
  }

  let activeFootwork = null;
  if (clip.footwork && clip.footwork.length > 0) {
    activeFootwork = clip.footwork[0];
    for (let i = 0; i < clip.footwork.length; i++) {
      if (t >= Math.max(0, clip.footwork[i].t - 0.03)) {
        activeFootwork = clip.footwork[i];
      }
    }
  }

  return {
    rootPos,
    rotations,
    ballPos,
    ballSpin,
    inContactWindow,
    activePhase,
    activeFootwork,
  };
}
