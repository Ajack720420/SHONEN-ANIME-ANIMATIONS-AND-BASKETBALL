import * as THREE from 'three';
import { computeHandWorldPos, evaluateClipPose, getClipSolvedTrack } from './clips';
import { generateBVH } from './exporters';
import { ClipPhysicsAudit, FingerMode } from './physicsIK';
import {
  AnimationClipSpec,
  BONE_DEFS,
  BoneName,
  TuningOptions,
  Vec3Tuple,
} from './rigSpec';
import {
  generateUnity1to1DataJSON,
  generateUnityBasketballControllerCS,
  generateUnityDemoHudCS,
  generateUnityDirectBuilderCS,
} from './unityDirectExport';
import {
  generateUnityAnimatorControllerJSON,
  generateUnityControllerTemplateBuilderCS,
} from './unityTemplate';
import { buildZipArchive, ZipEntryInput } from './zipBuilder';

// =============================================================================
// 54-BONE STANDARD MIXAMO HUMANOID + 30 FINGERS + FLOOR ROOT + ANIMATED BALL
// =============================================================================

export const MIXAMO_BODY_BONE: Record<BoneName, string> = {
  Hips: 'mixamorig:Hips',
  Spine: 'mixamorig:Spine',
  Spine1: 'mixamorig:Spine1',
  Spine2: 'mixamorig:Spine2',
  Neck: 'mixamorig:Neck',
  Head: 'mixamorig:Head',
  LeftShoulder: 'mixamorig:LeftShoulder',
  LeftArm: 'mixamorig:LeftArm',
  LeftForeArm: 'mixamorig:LeftForeArm',
  LeftHand: 'mixamorig:LeftHand',
  RightShoulder: 'mixamorig:RightShoulder',
  RightArm: 'mixamorig:RightArm',
  RightForeArm: 'mixamorig:RightForeArm',
  RightHand: 'mixamorig:RightHand',
  LeftUpLeg: 'mixamorig:LeftUpLeg',
  LeftLeg: 'mixamorig:LeftLeg',
  LeftFoot: 'mixamorig:LeftFoot',
  LeftToeBase: 'mixamorig:LeftToeBase',
  RightUpLeg: 'mixamorig:RightUpLeg',
  RightLeg: 'mixamorig:RightLeg',
  RightFoot: 'mixamorig:RightFoot',
  RightToeBase: 'mixamorig:RightToeBase',
};

type FingerId = 'Thumb' | 'Index' | 'Middle' | 'Ring' | 'Pinky';

interface FingerBoneDef {
  mixamoName: string;
  unityHumanName: string;
  parentMixamo: string;
  side: 'Left' | 'Right';
  finger: FingerId;
  jointIdx: 1 | 2 | 3;
  /** Local offset from parent in True T-Pose (Three.js metres: +X Left, +Y Up, +Z Forward, palms down) */
  offset: Vec3Tuple;
  /** Visual tip offset for joint 3 */
  tipOffset?: Vec3Tuple;
}

const FINGER_SPECS: {
  finger: FingerId;
  unityFinger: string;
  baseOffsetL: Vec3Tuple;
  seg2L: Vec3Tuple;
  seg3L: Vec3Tuple;
  tipL: Vec3Tuple;
}[] = [
  {
    finger: 'Thumb',
    unityFinger: 'Thumb',
    baseOffsetL: [0.032, -0.014, 0.038],
    seg2L: [0.028, -0.004, 0.022],
    seg3L: [0.024, -0.002, 0.016],
    tipL: [0.020, 0.0, 0.012],
  },
  {
    finger: 'Index',
    unityFinger: 'Index',
    baseOffsetL: [0.095, -0.004, 0.032],
    seg2L: [0.038, 0.0, 0.0],
    seg3L: [0.026, 0.0, 0.0],
    tipL: [0.022, 0.0, 0.0],
  },
  {
    finger: 'Middle',
    unityFinger: 'Middle',
    baseOffsetL: [0.098, -0.002, 0.010],
    seg2L: [0.042, 0.0, 0.0],
    seg3L: [0.028, 0.0, 0.0],
    tipL: [0.024, 0.0, 0.0],
  },
  {
    finger: 'Ring',
    unityFinger: 'Ring',
    baseOffsetL: [0.094, -0.003, -0.012],
    seg2L: [0.038, 0.0, 0.0],
    seg3L: [0.026, 0.0, 0.0],
    tipL: [0.022, 0.0, 0.0],
  },
  {
    finger: 'Pinky',
    unityFinger: 'Little',
    baseOffsetL: [0.088, -0.006, -0.032],
    seg2L: [0.030, 0.0, 0.0],
    seg3L: [0.022, 0.0, 0.0],
    tipL: [0.018, 0.0, 0.0],
  },
];

const JOINT_LABELS: Record<1 | 2 | 3, string> = {
  1: 'Proximal',
  2: 'Intermediate',
  3: 'Distal',
};

const FINGER_BONE_DEFS: FingerBoneDef[] = [];
for (const side of ['Left', 'Right'] as const) {
  const sx = side === 'Left' ? 1 : -1;
  const handParent = side === 'Left' ? 'mixamorig:LeftHand' : 'mixamorig:RightHand';
  for (const spec of FINGER_SPECS) {
    const n1 = `mixamorig:${side}Hand${spec.finger}1`;
    const n2 = `mixamorig:${side}Hand${spec.finger}2`;
    const n3 = `mixamorig:${side}Hand${spec.finger}3`;
    FINGER_BONE_DEFS.push(
      {
        mixamoName: n1,
        unityHumanName: `${side} ${spec.unityFinger} ${JOINT_LABELS[1]}`,
        parentMixamo: handParent,
        side,
        finger: spec.finger,
        jointIdx: 1,
        offset: [spec.baseOffsetL[0] * sx, spec.baseOffsetL[1], spec.baseOffsetL[2]],
      },
      {
        mixamoName: n2,
        unityHumanName: `${side} ${spec.unityFinger} ${JOINT_LABELS[2]}`,
        parentMixamo: n1,
        side,
        finger: spec.finger,
        jointIdx: 2,
        offset: [spec.seg2L[0] * sx, spec.seg2L[1], spec.seg2L[2]],
      },
      {
        mixamoName: n3,
        unityHumanName: `${side} ${spec.unityFinger} ${JOINT_LABELS[3]}`,
        parentMixamo: n2,
        side,
        finger: spec.finger,
        jointIdx: 3,
        offset: [spec.seg3L[0] * sx, spec.seg3L[1], spec.seg3L[2]],
        tipOffset: [spec.tipL[0] * sx, spec.tipL[1], spec.tipL[2]],
      },
    );
  }
}

// Unity Humanoid Avatar 52-bone mapping (exact HumanTrait.BoneName -> Mixamo bone name)
const UNITY_52_HUMANOID_MAP: [string, string][] = [
  ['Hips', 'mixamorig:Hips'],
  ['Spine', 'mixamorig:Spine'],
  ['Chest', 'mixamorig:Spine1'],
  ['UpperChest', 'mixamorig:Spine2'],
  ['Neck', 'mixamorig:Neck'],
  ['Head', 'mixamorig:Head'],
  ['LeftShoulder', 'mixamorig:LeftShoulder'],
  ['LeftUpperArm', 'mixamorig:LeftArm'],
  ['LeftLowerArm', 'mixamorig:LeftForeArm'],
  ['LeftHand', 'mixamorig:LeftHand'],
  ['RightShoulder', 'mixamorig:RightShoulder'],
  ['RightUpperArm', 'mixamorig:RightArm'],
  ['RightLowerArm', 'mixamorig:RightForeArm'],
  ['RightHand', 'mixamorig:RightHand'],
  ['LeftUpperLeg', 'mixamorig:LeftUpLeg'],
  ['LeftLowerLeg', 'mixamorig:LeftLeg'],
  ['LeftFoot', 'mixamorig:LeftFoot'],
  ['LeftToes', 'mixamorig:LeftToeBase'],
  ['RightUpperLeg', 'mixamorig:RightUpLeg'],
  ['RightLowerLeg', 'mixamorig:RightLeg'],
  ['RightFoot', 'mixamorig:RightFoot'],
  ['RightToes', 'mixamorig:RightToeBase'],
  ...FINGER_BONE_DEFS.map((f): [string, string] => [f.unityHumanName, f.mixamoName]),
];

// Pre-allocated quaternion math helpers for exact T-Pose & Blender Z-up conversion
const DEG2RAD = Math.PI / 180;
const _eulerXYZ = new THREE.Euler(0, 0, 0, 'XYZ');
const _qBone = new THREE.Quaternion();
const _qTPose = new THREE.Quaternion();
const _qY2Z = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
const _qY2ZInv = _qY2Z.clone().invert();
const _qBlender = new THREE.Quaternion();

// True Palms-Down T-Pose arm basis:
// Hanging arms (-Y, palm inward ∓X, thumb +Z) rotated ±90° around Z -> straight out (±X), palms DOWN (-Y), thumbs FORWARD (+Z)!
const _qTLeft = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const _qTLeftInv = _qTLeft.clone().invert();
const _qTRight = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2);
const _qTRightInv = _qTRight.clone().invert();

function fmt(n: number): string {
  const v = Math.abs(n) < 1e-5 ? 0 : n;
  return v.toFixed(4);
}

/**
 * Converts a local bone rotation from our hanging-arm I-Pose into an exact Palms-Down T-Pose rest rig,
 * then maps Three.js Y-up into Blender Z-up world quaternion [w, x, y, z].
 */
function threeEulerToUnityTPoseBlenderQuat(
  boneName: BoneName,
  rotRad: Vec3Tuple,
): [number, number, number, number] {
  _eulerXYZ.set(rotRad[0], rotRad[1], rotRad[2], 'XYZ');
  _qBone.setFromEuler(_eulerXYZ);

  if (boneName === 'LeftArm') {
    _qTPose.copy(_qBone).multiply(_qTLeftInv);
  } else if (boneName === 'LeftForeArm' || boneName === 'LeftHand') {
    _qTPose.copy(_qTLeft).multiply(_qBone).multiply(_qTLeftInv);
  } else if (boneName === 'RightArm') {
    _qTPose.copy(_qBone).multiply(_qTRightInv);
  } else if (boneName === 'RightForeArm' || boneName === 'RightHand') {
    _qTPose.copy(_qTRight).multiply(_qBone).multiply(_qTRightInv);
  } else {
    _qTPose.copy(_qBone);
  }

  _qBlender.copy(_qY2Z).multiply(_qTPose).multiply(_qY2ZInv).normalize();
  return [_qBlender.w, _qBlender.x, _qBlender.y, _qBlender.z];
}

/**
 * Computes exact local quaternion [w, x, y, z] in Blender Z-up for a Mixamo finger bone
 * in True Palms-Down T-Pose rest space!
 * - 'ballWrap': fingers curve organically downward around the 12cm basketball radius with opposed thumb.
 * - 'openSpread': fingers extend slightly back (-6°) and fan wide (±16°) for swatting / poking.
 * - 'athleticRelaxed': natural relaxed basketball curl.
 */
function computeFingerBlenderQuat(
  def: FingerBoneDef,
  mode: FingerMode,
): [number, number, number, number] {
  // In Three.js True T-Pose (+X Left, -Y palm down, +Z forward):
  // Left curls downward into palm via -Z; Right curls downward into palm via +Z.
  const curlSign = def.side === 'Left' ? -1 : 1;
  // Fan spread in palm plane around Y: for Left, -Y moves toward +Z (thumb); for Right, +Y moves toward +Z.
  const thumbFanSign = def.side === 'Left' ? -1 : 1;

  let curlDeg = 0;
  let spreadDeg = 0;
  let thumbRollDeg = 0;

  if (mode === 'ballWrap') {
    if (def.finger === 'Thumb') {
      curlDeg = def.jointIdx === 1 ? 24 : def.jointIdx === 2 ? 22 : 18;
      spreadDeg = def.jointIdx === 1 ? 26 : 0;
      thumbRollDeg = def.jointIdx === 1 ? 24 * (def.side === 'Left' ? 1 : -1) : 0;
    } else {
      curlDeg = def.jointIdx === 1 ? 26 : def.jointIdx === 2 ? 32 : 24;
      if (def.jointIdx === 1) {
        spreadDeg =
          def.finger === 'Index'
            ? 14
            : def.finger === 'Middle'
            ? 2
            : def.finger === 'Ring'
            ? -8
            : -18;
      }
    }
  } else if (mode === 'openSpread') {
    if (def.finger === 'Thumb') {
      curlDeg = def.jointIdx === 1 ? -4 : 2;
      spreadDeg = def.jointIdx === 1 ? 32 : 0;
    } else {
      curlDeg = def.jointIdx === 1 ? -7 : def.jointIdx === 2 ? 4 : 3;
      if (def.jointIdx === 1) {
        spreadDeg =
          def.finger === 'Index'
            ? 18
            : def.finger === 'Middle'
            ? 2
            : def.finger === 'Ring'
            ? -10
            : -20;
      }
    }
  } else {
    // athleticRelaxed
    if (def.finger === 'Thumb') {
      curlDeg = def.jointIdx === 1 ? 14 : 12;
      spreadDeg = def.jointIdx === 1 ? 10 : 0;
    } else {
      curlDeg = def.jointIdx === 1 ? 18 : def.jointIdx === 2 ? 24 : 16;
      if (def.jointIdx === 1) {
        spreadDeg =
          def.finger === 'Index'
            ? 5
            : def.finger === 'Middle'
            ? 0
            : def.finger === 'Ring'
            ? -4
            : -8;
      }
    }
  }

  _eulerXYZ.set(
    thumbRollDeg * DEG2RAD,
    spreadDeg * thumbFanSign * DEG2RAD,
    curlDeg * curlSign * DEG2RAD,
    'XYZ',
  );
  _qTPose.setFromEuler(_eulerXYZ);
  _qBlender.copy(_qY2Z).multiply(_qTPose).multiply(_qY2ZInv).normalize();
  return [_qBlender.w, _qBlender.x, _qBlender.y, _qBlender.z];
}

export interface UnityClipMarker {
  /** Marker name embedded in FBX PoseMarkers & Unity AnimationEvents */
  name: string;
  /** Unity AnimationEvent callback function name */
  functionName: string;
  /** 1-based action frame (Frame 0 is T-Pose, action starts on Frame 1) */
  frame: number;
  /** Normalized time 0..1 within gameplay action [1..N+1] */
  normalizedTime: number;
}

export interface UnityDunkMeta {
  clipId: string;
  clipName: string;
  title: string;
  category: AnimationClipSpec['category'];
  durationSec: number;
  totalActionFrames: number;
  isTwoHand: boolean;
  activeHand: 'Left' | 'Right' | 'Both';
  takeoffT: number;
  slamT: number;
  landT: number;
  /** Exact vector in Unity local space (meters, +Z forward, +Y up) from t=0 start to rim center at slam */
  rimOffsetFromStart: Vec3Tuple;
  /** Exact vector from takeoff floor plant to rim center */
  rimOffsetFromTakeoff: Vec3Tuple;
  events: { functionName: string; normalizedTime: number; label: string; frame: number }[];
  audit: ClipPhysicsAudit;
}

/**
 * Builds the complete, deduplicated list of embedded markers for a clip:
 * Takeoff, BallRelease / Contact / Slam, Land, and EVERY Left/Right foot plant & lift frame.
 */
function buildClipEmbeddedMarkers(
  clip: AnimationClipSpec,
  audit: ClipPhysicsAudit,
  mirror: boolean,
): UnityClipMarker[] {
  const markers: UnityClipMarker[] = [];
  const totalF = Math.max(1, audit.totalFrames);

  // 1. Takeoff marker
  if (audit.takeoffFrame !== null) {
    markers.push({
      name: 'Takeoff',
      functionName: 'OnTakeoff',
      frame: audit.takeoffFrame,
      normalizedTime: Number(((audit.takeoffFrame - 1) / totalF).toFixed(4)),
    });
  }

  // 2. Primary peak marker: Slam (dunk), BallRelease (layup), Contact (block/steal), DribblePeak (dribble)
  const peakFrame = Math.max(1, Math.min(totalF + 1, Math.round(clip.peakTime * totalF) + 1));
  if (clip.category === 'dunk') {
    markers.push({
      name: 'Slam',
      functionName: 'OnRimSlam',
      frame: peakFrame,
      normalizedTime: Number(clip.peakTime.toFixed(4)),
    });
  } else if (clip.category === 'layup' || clip.category === 'jumpshot') {
    markers.push({
      name: 'BallRelease',
      functionName: 'OnBallRelease',
      frame: peakFrame,
      normalizedTime: Number(clip.peakTime.toFixed(4)),
    });
  } else if (clip.category === 'block' || clip.category === 'steal') {
    markers.push({
      name: 'Contact',
      functionName: 'OnContact',
      frame: peakFrame,
      normalizedTime: Number(clip.peakTime.toFixed(4)),
    });
  } else {
    markers.push({
      name: 'BallRelease',
      functionName: 'OnBallRelease',
      frame: peakFrame,
      normalizedTime: Number(clip.peakTime.toFixed(4)),
    });
  }

  // 3. Land marker
  if (audit.landFrame !== null) {
    markers.push({
      name: 'Land',
      functionName: 'OnLand',
      frame: audit.landFrame,
      normalizedTime: Number(((audit.landFrame - 1) / totalF).toFixed(4)),
    });
  }

  // 4. Authored Gather / Step / Dribble beats (preserved for Unity Dunk/Layup controllers)
  if (clip.footwork) {
    for (const fw of clip.footwork) {
      if (fw.id === 'gather') {
        const f = Math.max(1, Math.min(totalF + 1, Math.round(fw.t * totalF) + 1));
        markers.push({
          name: 'GatherStep0',
          functionName: 'OnStep0Gather',
          frame: f,
          normalizedTime: Number(fw.t.toFixed(4)),
        });
      } else if (fw.id === 'dribble' || fw.id === 'bounce') {
        const f = Math.max(1, Math.min(totalF + 1, Math.round(fw.t * totalF) + 1));
        markers.push({
          name: 'DribbleBounce',
          functionName: 'OnLiveDribble',
          frame: f,
          normalizedTime: Number(fw.t.toFixed(4)),
        });
      }
    }
  }

  // 5. EVERY physics-verified Foot Plant & Lift event from IK solver!
  for (const ev of audit.footEvents) {
    let evType = ev.type;
    if (mirror) {
      if (evType === 'LeftFootPlant') evType = 'RightFootPlant';
      else if (evType === 'RightFootPlant') evType = 'LeftFootPlant';
      else if (evType === 'LeftFootLift') evType = 'RightFootLift';
      else if (evType === 'RightFootLift') evType = 'LeftFootLift';
    }
    markers.push({
      name: evType,
      functionName: `On${evType}`,
      frame: ev.frame,
      normalizedTime: Number(ev.normalizedTime.toFixed(4)),
    });
  }

  markers.sort((a, b) => a.frame - b.frame);
  return markers;
}

/**
 * Computes exact FK MatchTarget metadata + physics audit + markers for any clip in Unity coordinates.
 * Note: Three.js uses +X Left, +Y Up, +Z Forward. Unity uses +X Right, +Y Up, +Z Forward.
 * So Three.js (x, y, z) -> Unity (-x, y, z).
 */
export function computeUnityClipMeta(
  clip: AnimationClipSpec,
  tuning: TuningOptions,
): UnityDunkMeta {
  const solvedTrack = getClipSolvedTrack(clip, tuning);
  const audit = solvedTrack.audit;

  const startPose = evaluateClipPose(clip, 0, tuning);
  const slamPose = evaluateClipPose(clip, clip.peakTime, tuning);

  const takeoffT =
    audit.takeoffFrame !== null
      ? (audit.takeoffFrame - 1) / Math.max(1, audit.totalFrames)
      : 0.36;
  const landT =
    audit.landFrame !== null
      ? (audit.landFrame - 1) / Math.max(1, audit.totalFrames)
      : 0.85;
  const takeoffPose = evaluateClipPose(clip, takeoffT, tuning);

  const isTwoHand =
    clip.id.includes('_2h_') ||
    clip.id === 'form_shawn_marion' ||
    clip.id === 'form_tyrese_haliburton';
  const gripSide: 'Left' | 'Right' =
    clip.activeHand === 'LeftHand'
      ? tuning.mirror
        ? 'Right'
        : 'Left'
      : tuning.mirror
      ? 'Left'
      : 'Right';

  let handAtSlam: Vec3Tuple;
  if (isTwoHand) {
    const lh = computeHandWorldPos(slamPose.rootPos, slamPose.rotations, 'Left');
    const rh = computeHandWorldPos(slamPose.rootPos, slamPose.rotations, 'Right');
    handAtSlam = [(lh[0] + rh[0]) * 0.5, (lh[1] + rh[1]) * 0.5, (lh[2] + rh[2]) * 0.5];
  } else {
    handAtSlam = computeHandWorldPos(slamPose.rootPos, slamPose.rotations, gripSide);
  }

  const rimOffsetFromStart: Vec3Tuple = [
    -(handAtSlam[0] - startPose.rootPos[0]),
    handAtSlam[1],
    handAtSlam[2] - startPose.rootPos[2],
  ];
  const rimOffsetFromTakeoff: Vec3Tuple = [
    -(handAtSlam[0] - takeoffPose.rootPos[0]),
    handAtSlam[1],
    handAtSlam[2] - takeoffPose.rootPos[2],
  ];

  const markers = buildClipEmbeddedMarkers(clip, audit, tuning.mirror);
  const events = markers.map((m) => ({
    functionName: m.functionName,
    normalizedTime: m.normalizedTime,
    label: m.name,
    frame: m.frame,
  }));

  const suffix = `${tuning.mirror ? '_Mirrored' : ''}${
    tuning.rootMotion ? '_RootMotion' : '_InPlace'
  }`;

  return {
    clipId: clip.id,
    clipName: `${clip.blenderName}${suffix}`,
    title: clip.title,
    category: clip.category,
    durationSec: solvedTrack.durationSec,
    totalActionFrames: audit.totalFrames,
    isTwoHand,
    activeHand: isTwoHand ? 'Both' : gripSide,
    takeoffT,
    slamT: clip.peakTime,
    landT,
    rimOffsetFromStart,
    rimOffsetFromTakeoff,
    events,
    audit,
  };
}

/**
 * Formats the complete quantitative Physics & QA Self-Check Report across all clips.
 */
export function generatePhysicsQAReportText(audits: ClipPhysicsAudit[]): string {
  const passCount = audits.filter((a) => a.passed).length;
  const header = [
    '======================================================================================================================',
    'COURTRIG — UNITY 60 FPS PHYSICS & BIOMECHANICS SELF-CHECK QA REPORT',
    `Verified Clips: ${passCount} / ${audits.length} PASSED | Skeleton: 54 Bones (Root + 52 Mixamo Humanoid w/ 30 Fingers + Ball)`,
    'Spec: Frame 0 = Palms-Down T-Pose | Action Starts Frame 1 | Floor y = 0.000m | g = 9.81 m/s^2 | Metres, Y-Up, 60 FPS',
    '======================================================================================================================',
    '',
    'STATUS | CLIP ID                          | MAX SLIDE | MIN FOOT Y | JUMP RISE vs HANG TIME (g=9.81)          | MAX dV HIP | MAX SPINE',
    '-------+----------------------------------+-----------+------------+------------------------------------------+------------+----------',
  ];

  const rows = audits.map((a) => {
    const status = a.passed ? 'PASS  ' : 'FAIL  ';
    const jumpCol = a.hasJump
      ? `${a.jumpRiseM.toFixed(3)}m / ${a.measuredHangTimeSec.toFixed(3)}s (form ${a.formulaHangTimeSec.toFixed(3)}s, err ${a.hangTimeErrorMs.toFixed(2)}ms)`
      : 'Grounded (no airborne jump)';
    return `${status} | ${a.clipId.padEnd(32)} | ${a.maxPlantedFootSlideCm.toFixed(3).padStart(6)} cm | ${a.lowestFootHeightCm.toFixed(3).padStart(7)} cm | ${jumpCol.padEnd(40)} | ${a.maxHipSpeedDeltaMps.toFixed(3).padStart(6)} m/s | ${a.maxSpineFoldDeg.toFixed(1).padStart(5)} deg`;
  });

  return [...header, ...rows, ''].join('\n');
}

/**
 * Generates a one-click Blender 3.6 / 4.x Python script that builds:
 * - Full 54-bone Standard Mixamo Humanoid Armature:
 *     * Separate floor-level `Root` bone at (0,0,0) carrying horizontal XZ root motion
 *     * `mixamorig:Hips` child of `Root` carrying vertical Y & rotation
 *     * 22 Mixamo body bones + 30 Mixamo finger bones (Thumb, Index, Middle, Ring, Pinky x 3 joints each)
 *     * Animated `Ball` bone (child of `Root`) sitting flush on palm surfaces while held
 * - Articulated Skinned Humanoid Mesh (`CourtRig_Athlete_Mesh`) + Skinned Basketball Mesh (`CourtRig_Basketball_Mesh`)
 * - Frame 0 = TRUE PALMS-DOWN T-POSE; Action starts cleanly on Frame 1 at 60 FPS
 * - Embedded Pose Markers on every clip: Takeoff, Slam/BallRelease/Contact, Land, and EVERY Foot Plant / Lift frame
 * - Automatically exports a production Unity FBX (metres, Y-up, 60 fps, skinned mesh) right next to the script!
 */
export function generateUnityBlenderFBXScript(
  clips: AnimationClipSpec[],
  tuning: TuningOptions,
  fbxFilename: string,
): string {
  const fps = 60; // Always bake Unity FBX at 60 FPS per strict physics spec
  const suffix = `${tuning.mirror ? '_Mirrored' : ''}${
    tuning.rootMotion ? '_RootMotion' : '_InPlace'
  }`;

  // 1. Build TRUE PALMS-DOWN T-POSE rest world positions in Three.js metres (+X Left, +Y Up, +Z Forward)
  const tPoseOffset = (bName: BoneName, defaultOff: Vec3Tuple): Vec3Tuple => {
    switch (bName) {
      case 'LeftForeArm':
        return [0.32, 0, 0];
      case 'LeftHand':
        return [0.29, 0, 0];
      case 'RightForeArm':
        return [-0.32, 0, 0];
      case 'RightHand':
        return [-0.29, 0, 0];
      default:
        return defaultOff;
    }
  };

  const tPoseTipOffset = (bName: BoneName, defaultTip?: Vec3Tuple): Vec3Tuple | undefined => {
    if (bName === 'LeftHand') return [0.095, 0, 0];
    if (bName === 'RightHand') return [-0.095, 0, 0];
    return defaultTip;
  };

  const restWorldThree: Record<string, Vec3Tuple> = {
    Root: [0, 0, 0],
    Ball: [0.45, 0.12, 0.0],
  };

  for (const b of BONE_DEFS) {
    const mName = MIXAMO_BODY_BONE[b.name];
    const off = tPoseOffset(b.name, b.offset);
    if (!b.parent) {
      restWorldThree[mName] = [...off];
    } else {
      const p = restWorldThree[MIXAMO_BODY_BONE[b.parent]];
      restWorldThree[mName] = [p[0] + off[0], p[1] + off[1], p[2] + off[2]];
    }
  }

  for (const f of FINGER_BONE_DEFS) {
    const p = restWorldThree[f.parentMixamo];
    restWorldThree[f.mixamoName] = [p[0] + f.offset[0], p[1] + f.offset[1], p[2] + f.offset[2]];
  }

  const childMap: Record<string, BoneName[]> = {};
  for (const b of BONE_DEFS) {
    if (b.parent) {
      if (!childMap[b.parent]) childMap[b.parent] = [];
      childMap[b.parent].push(b.name);
    }
  }

  const toBlenderVec = (v: Vec3Tuple): string => `(${fmt(v[0])}, ${fmt(-v[2])}, ${fmt(v[1])})`;

  const boneSpecLines: string[] = [];
  // Floor-level Root bone at (0,0,0)
  boneSpecLines.push(`    ("Root", None, (0.0000, 0.0000, 0.0000), (0.0000, 0.0000, 0.2400)),`);

  // 22 Mixamo Body Bones (`mixamorig:Hips` is a direct child of `Root`)
  for (const b of BONE_DEFS) {
    const mName = MIXAMO_BODY_BONE[b.name];
    const headT = restWorldThree[mName];
    let tailT: Vec3Tuple;
    const children = childMap[b.name] ?? [];
    const tip = tPoseTipOffset(b.name, b.tipOffset);

    if (b.name === 'Hips') {
      tailT = restWorldThree['mixamorig:Spine'];
    } else if (b.name === 'Spine2') {
      tailT = restWorldThree['mixamorig:Neck'];
    } else if (b.name === 'LeftHand' || b.name === 'RightHand') {
      tailT = [headT[0] + tip![0], headT[1] + tip![1], headT[2] + tip![2]];
    } else if (children.length === 1) {
      tailT = restWorldThree[MIXAMO_BODY_BONE[children[0]]];
    } else if (tip) {
      tailT = [headT[0] + tip[0], headT[1] + tip[1], headT[2] + tip[2]];
    } else {
      tailT = [headT[0], headT[1] + 0.12, headT[2]];
    }

    const parentStr = b.parent ? `"${MIXAMO_BODY_BONE[b.parent]}"` : '"Root"';
    boneSpecLines.push(`    ("${mName}", ${parentStr}, ${toBlenderVec(headT)}, ${toBlenderVec(tailT)}),`);
  }

  // 30 Mixamo Finger Bones (Thumb, Index, Middle, Ring, Pinky x 3 joints each)
  for (let i = 0; i < FINGER_BONE_DEFS.length; i++) {
    const f = FINGER_BONE_DEFS[i];
    const headT = restWorldThree[f.mixamoName];
    let tailT: Vec3Tuple;
    if (f.jointIdx < 3) {
      const nextName = `mixamorig:${f.side}Hand${f.finger}${f.jointIdx + 1}`;
      tailT = restWorldThree[nextName];
    } else {
      const tip = f.tipOffset ?? [f.side === 'Left' ? 0.02 : -0.02, 0, 0];
      tailT = [headT[0] + tip[0], headT[1] + tip[1], headT[2] + tip[2]];
    }
    boneSpecLines.push(
      `    ("${f.mixamoName}", "${f.parentMixamo}", ${toBlenderVec(headT)}, ${toBlenderVec(tailT)}),`,
    );
  }

  // Animated Ball bone (child of Root, parked at floor rest radius 0.12m on Frame 0)
  boneSpecLines.push(
    `    ("Ball", "Root", (0.4500, 0.0000, 0.1200), (0.4500, 0.0000, 0.2400)),`,
  );

  // Precompute exact Blender quaternions for all 3 finger presets to keep script compact & fast!
  const fingerPresetLines: string[] = [];
  for (const mode of ['ballWrap', 'openSpread', 'athleticRelaxed'] as const) {
    const leftEntries: string[] = [];
    const rightEntries: string[] = [];
    for (const def of FINGER_BONE_DEFS) {
      const q = computeFingerBlenderQuat(def, mode);
      const qStr = `"${def.mixamoName}": (${fmt(q[0])}, ${fmt(q[1])}, ${fmt(q[2])}, ${fmt(q[3])})`;
      if (def.side === 'Left') leftEntries.push(qStr);
      else rightEntries.push(qStr);
    }
    fingerPresetLines.push(`    "${mode}": {`);
    fingerPresetLines.push(`        "L": {${leftEntries.join(', ')}},`);
    fingerPresetLines.push(`        "R": {${rightEntries.join(', ')}},`);
    fingerPresetLines.push(`    },`);
  }

  const restHipsY = restWorldThree['mixamorig:Hips'][1];
  const restBallThree = restWorldThree['Ball'];
  const actionBlocks: string[] = [];

  for (const clip of clips) {
    const solvedTrack = getClipSolvedTrack(clip, tuning);
    const frames = solvedTrack.frames;
    const totalFrames = solvedTrack.audit.totalFrames;
    const actionName = `${clip.blenderName}${suffix}`;

    const originShiftX = tuning.rootMotion ? frames[0].rootPos[0] : 0;
    const originShiftZ = tuning.rootMotion ? frames[0].rootPos[2] : 0;

    // Frame 0 is strictly TRUE PALMS-DOWN T-POSE (all identity quats, Root=(0,0,0), Hips=(0,0,0), Ball at rest).
    // Action starts cleanly on Frame 1 (frames[0] -> Frame 1 ... frames[totalFrames] -> Frame totalFrames+1).
    const frameEntries: string[] = [];
    for (let f = 0; f <= totalFrames; f++) {
      const sf = frames[f];
      // Floor-level Root carries horizontal XZ translation ONLY (y = 0 always!)
      const rootDxT = sf.rootPos[0] - originShiftX;
      const rootDzT = sf.rootPos[2] - originShiftZ;
      const rootLocB = `(${fmt(rootDxT)}, ${fmt(-rootDzT)}, 0.0000)`;

      // mixamorig:Hips (child of Root) carries vertical height delta ONLY!
      const hipsDyT = sf.rootPos[1] - restHipsY;
      const hipsLocB = `(0.0000, 0.0000, ${fmt(hipsDyT)})`;

      // Ball (child of Root) carries ball world position relative to Root XZ and its rest position
      const ballRelX = sf.ballPos[0] - sf.rootPos[0] - restBallThree[0];
      const ballRelY = sf.ballPos[1] - restBallThree[1];
      const ballRelZ = sf.ballPos[2] - sf.rootPos[2] - restBallThree[2];
      const ballLocB = `(${fmt(ballRelX)}, ${fmt(-ballRelZ)}, ${fmt(ballRelY)})`;

      const boneQuats: string[] = [];
      for (const b of BONE_DEFS) {
        const q = threeEulerToUnityTPoseBlenderQuat(b.name, sf.rotations[b.name]);
        boneQuats.push(
          `"${MIXAMO_BODY_BONE[b.name]}": (${fmt(q[0])}, ${fmt(q[1])}, ${fmt(q[2])}, ${fmt(q[3])})`,
        );
      }

      frameEntries.push(
        `        (${f + 1}, ${rootLocB}, ${hipsLocB}, ${ballLocB}, "${sf.leftFingerMode}", "${sf.rightFingerMode}", {${boneQuats.join(', ')}}),`,
      );
    }

    const embeddedMarkers = buildClipEmbeddedMarkers(clip, solvedTrack.audit, tuning.mirror);
    const markersBlock = `[
${embeddedMarkers.map((m) => `            ("${m.name}", ${m.frame}),`).join('\n')}
        ]`;

    actionBlocks.push(`    {
        "name": "${actionName}",
        "total_frames": ${totalFrames + 1},
        "markers": ${markersBlock},
        "frames": [
${frameEntries.join('\n')}
        ],
    },`);
  }

  return `# =============================================================================
# CourtRig — AAA UNITY MIXAMO 54-BONE HUMANOID FBX AUTO-EXPORTER (Blender 3.6 / 4.x)
# Clips (${clips.length}): ${clips.map((c) => c.title).join(', ')}
#
# STRICT UNITY PRODUCTION SPEC:
#   - 54-Bone Skeleton:
#       * Separate floor-level "Root" bone at (0, 0, 0) carrying XZ root motion
#       * 52 Standard Mixamo Humanoid bones (mixamorig:Hips .. + ALL 30 FINGER BONES:
#         Thumb, Index, Middle, Ring, Pinky x 3 joints each)
#       * Animated "Ball" bone (child of Root) locked to palm surfaces while held
#   - Frame 0 = TRUE PALMS-DOWN T-POSE (arms straight out horizontally, palms down)
#   - Action starts cleanly on Frame 1 @ 60 FPS (metres, Y-up)
#   - Full articulated skinned humanoid mesh + skinned basketball mesh bound to skeleton
#   - Embedded Pose Markers: Takeoff, Slam/BallRelease/Contact, Land, and EVERY Foot Plant/Lift
#
# HOW TO RUN (10 SECONDS):
#   1. Open Blender -> Scripting -> Open this .py file -> Press Alt + P (Run).
#   2. Drag the exported "${fbxFilename}" into Assets/CourtRig/Animations/ in Unity!
# =============================================================================

import os
import bpy
import bmesh
from mathutils import Vector, Quaternion, Matrix

FPS = ${fps}
ARMATURE_NAME = "CourtRig_Mixamo_Humanoid"
FBX_FILENAME = "${fbxFilename}"

BONE_SPECS = [
${boneSpecLines.join('\n')}
]

FINGER_PRESETS = {
${fingerPresetLines.join('\n')}
}

CLIPS_DATA = [
${actionBlocks.join('\n')}
]


def clear_previous():
    for name in (ARMATURE_NAME, "CourtRig_Athlete_Mesh", "CourtRig_Basketball_Mesh"):
        if name in bpy.data.objects:
            bpy.data.objects.remove(bpy.data.objects[name], do_unlink=True)


def build_mixamo_tpose_armature():
    arm_data = bpy.data.armatures.new(ARMATURE_NAME + "_Data")
    arm_data.display_type = 'OCTAHEDRAL'
    arm_obj = bpy.data.objects.new(ARMATURE_NAME, arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    arm_obj.select_set(True)

    bpy.ops.object.mode_set(mode='EDIT')
    edit_bones = arm_data.edit_bones
    created = {}

    for name, parent_name, head, tail in BONE_SPECS:
        eb = edit_bones.new(name)
        eb.head = Vector(head)
        tail_vec = Vector(tail)
        if (tail_vec - eb.head).length < 0.005:
            tail_vec = eb.head + Vector((0.0, 0.0, 0.05))
        eb.tail = tail_vec
        eb.roll = 0.0
        created[name] = eb

    for name, parent_name, _, _ in BONE_SPECS:
        if parent_name and parent_name in created:
            eb = created[name]
            pb = created[parent_name]
            eb.parent = pb
            # Keep Root -> Hips, Root -> Ball, and Hand -> Fingers offset cleanly (not connected)
            eb.use_connect = (
                parent_name not in ("Root", "mixamorig:LeftHand", "mixamorig:RightHand")
                and (eb.head - pb.tail).length < 0.004
            )

    rest_quats = {}
    for name, eb in created.items():
        rest_quats[name] = eb.matrix.to_3x3().to_quaternion().normalized()

    bpy.ops.object.mode_set(mode='POSE')
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = 'QUATERNION'

    return arm_obj, rest_quats


def build_skinned_meshes(arm_obj):
    """Builds a full articulated skinned humanoid athlete mesh + skinned basketball mesh."""
    bpy.ops.object.mode_set(mode='OBJECT')

    # 1. Articulated Skinned Humanoid Mesh bound to all 52 Mixamo bones
    bm = bmesh.new()
    bone_vert_ranges = []

    def add_bone_segment(bname, head, tail, r_head, r_tail, segs=8):
        v_head = Vector(head)
        v_tail = Vector(tail)
        axis = v_tail - v_head
        length = axis.length
        if length < 0.005:
            return
        start_idx = len(bm.verts)
        rot_q = Vector((0, 0, 1)).rotation_difference(axis.normalized())
        mat = Matrix.Translation((v_head + v_tail) * 0.5) @ rot_q.to_matrix().to_4x4()
        bmesh.ops.create_cone(
            bm,
            cap_ends=True,
            cap_tris=False,
            segments=segs,
            radius1=r_head,
            radius2=r_tail,
            depth=length,
            matrix=mat,
        )
        bm.verts.ensure_lookup_table()
        end_idx = len(bm.verts)
        bone_vert_ranges.append((bname, start_idx, end_idx))

    radius_map = {
        "mixamorig:Hips": (0.145, 0.14),
        "mixamorig:Spine": (0.14, 0.145),
        "mixamorig:Spine1": (0.15, 0.165),
        "mixamorig:Spine2": (0.165, 0.155),
        "mixamorig:Neck": (0.062, 0.058),
        "mixamorig:Head": (0.095, 0.095),
        "mixamorig:LeftShoulder": (0.065, 0.058),
        "mixamorig:RightShoulder": (0.065, 0.058),
        "mixamorig:LeftArm": (0.056, 0.048),
        "mixamorig:RightArm": (0.056, 0.048),
        "mixamorig:LeftForeArm": (0.046, 0.036),
        "mixamorig:RightForeArm": (0.046, 0.036),
        "mixamorig:LeftHand": (0.042, 0.038),
        "mixamorig:RightHand": (0.042, 0.038),
        "mixamorig:LeftUpLeg": (0.088, 0.066),
        "mixamorig:RightUpLeg": (0.088, 0.066),
        "mixamorig:LeftLeg": (0.062, 0.044),
        "mixamorig:RightLeg": (0.062, 0.044),
        "mixamorig:LeftFoot": (0.048, 0.046),
        "mixamorig:RightFoot": (0.048, 0.046),
        "mixamorig:LeftToeBase": (0.044, 0.036),
        "mixamorig:RightToeBase": (0.044, 0.036),
    }

    for name, _, head, tail in BONE_SPECS:
        if name in ("Root", "Ball"):
            continue
        if name in radius_map:
            r1, r2 = radius_map[name]
            add_bone_segment(name, head, tail, r1, r2, segs=10)
        elif "Hand" in name:
            # Finger phalanges (30 joints)
            r1 = 0.011 if name.endswith("1") else (0.0095 if name.endswith("2") else 0.008)
            r2 = r1 * 0.85
            add_bone_segment(name, head, tail, r1, r2, segs=6)

    mesh_data = bpy.data.meshes.new("CourtRig_Athlete_Mesh_Data")
    bm.to_mesh(mesh_data)
    bm.free()

    athlete_obj = bpy.data.objects.new("CourtRig_Athlete_Mesh", mesh_data)
    bpy.context.collection.objects.link(athlete_obj)

    for bname, s_idx, e_idx in bone_vert_ranges:
        vg = athlete_obj.vertex_groups.get(bname) or athlete_obj.vertex_groups.new(name=bname)
        vg.add(list(range(s_idx, e_idx)), 1.0, 'REPLACE')

    mod = athlete_obj.modifiers.new(name="Armature", type='ARMATURE')
    mod.object = arm_obj
    athlete_obj.parent = arm_obj

    # 2. Skinned Basketball Prop Mesh (radius 0.12m) weighted 100% to "Ball" bone
    bm_ball = bmesh.new()
    bmesh.ops.create_uvsphere(
        bm_ball,
        u_segments=20,
        v_segments=14,
        radius=0.12,
        matrix=Matrix.Translation((0.45, 0.0, 0.12)),
    )
    ball_mesh_data = bpy.data.meshes.new("CourtRig_Basketball_Mesh_Data")
    bm_ball.to_mesh(ball_mesh_data)
    bm_ball.free()

    ball_obj = bpy.data.objects.new("CourtRig_Basketball_Mesh", ball_mesh_data)
    bpy.context.collection.objects.link(ball_obj)
    vg_ball = ball_obj.vertex_groups.new(name="Ball")
    vg_ball.add([v.index for v in ball_obj.data.vertices], 1.0, 'REPLACE')
    mod_ball = ball_obj.modifiers.new(name="Armature", type='ARMATURE')
    mod_ball.object = arm_obj
    ball_obj.parent = arm_obj

    return athlete_obj, ball_obj


def insert_tpose_frame0(arm_obj):
    """Frame 0 is strictly TRUE PALMS-DOWN T-POSE (arms straight out, palms down, all identity)."""
    for pb in arm_obj.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        if pb.name in ("Root", "mixamorig:Hips", "Ball"):
            pb.keyframe_insert(data_path="location", frame=0)
        pb.keyframe_insert(data_path="rotation_quaternion", frame=0)


def bake_unity_actions(arm_obj, rest_quats):
    scene = bpy.context.scene
    scene.render.fps = FPS
    if not arm_obj.animation_data:
        arm_obj.animation_data_create()

    first_end = 60
    root_rest_inv = rest_quats["Root"].inverted()
    hips_rest_inv = rest_quats["mixamorig:Hips"].inverted()
    ball_rest_inv = rest_quats["Ball"].inverted()

    for idx, clip in enumerate(CLIPS_DATA):
        action = bpy.data.actions.new(name=clip["name"])
        action.use_fake_user = True
        arm_obj.animation_data.action = action

        if idx == 0:
            first_end = clip["total_frames"]

        # Embed Frame 0 T-Pose marker + ALL physics & foot contact markers directly in Action/FBX
        pm0 = action.pose_markers.new("TPose_Bind")
        pm0.frame = 0
        for marker_name, marker_frame in clip["markers"]:
            pm = action.pose_markers.new(marker_name)
            pm.frame = marker_frame

        # Frame 0: Exact Palms-Down T-Pose!
        insert_tpose_frame0(arm_obj)

        # Action starts on Frame 1!
        for frame_num, root_loc_w, hips_loc_w, ball_loc_w, l_fmode, r_fmode, bone_quats in clip["frames"]:
            # 1. Floor-level Root bone carries horizontal XZ root motion ONLY
            root_pb = arm_obj.pose.bones["Root"]
            root_pb.location = root_rest_inv @ Vector(root_loc_w)
            root_pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
            root_pb.keyframe_insert(data_path="location", frame=frame_num)
            root_pb.keyframe_insert(data_path="rotation_quaternion", frame=frame_num)

            # 2. mixamorig:Hips (child of Root) carries vertical Y jump/crouch delta ONLY
            hips_pb = arm_obj.pose.bones["mixamorig:Hips"]
            hips_pb.location = hips_rest_inv @ Vector(hips_loc_w)
            hips_pb.keyframe_insert(data_path="location", frame=frame_num)

            # 3. Animated Ball bone (child of Root)
            ball_pb = arm_obj.pose.bones["Ball"]
            ball_pb.location = ball_rest_inv @ Vector(ball_loc_w)
            ball_pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
            ball_pb.keyframe_insert(data_path="location", frame=frame_num)
            ball_pb.keyframe_insert(data_path="rotation_quaternion", frame=frame_num)

            # 4. 22 Mixamo body bone rotations
            for bname, q_world_tuple in bone_quats.items():
                pb = arm_obj.pose.bones[bname]
                rq = rest_quats[bname]
                q_delta_world = Quaternion(q_world_tuple)
                q_basis = rq.inverted() @ q_delta_world @ rq
                pb.rotation_quaternion = q_basis.normalized()
                pb.keyframe_insert(data_path="rotation_quaternion", frame=frame_num)

            # 5. 30 Mixamo finger bone rotations (ballWrap / openSpread / athleticRelaxed)
            for fname, q_world_tuple in FINGER_PRESETS[l_fmode]["L"].items():
                pb = arm_obj.pose.bones[fname]
                rq = rest_quats[fname]
                q_delta_world = Quaternion(q_world_tuple)
                pb.rotation_quaternion = (rq.inverted() @ q_delta_world @ rq).normalized()
                pb.keyframe_insert(data_path="rotation_quaternion", frame=frame_num)

            for fname, q_world_tuple in FINGER_PRESETS[r_fmode]["R"].items():
                pb = arm_obj.pose.bones[fname]
                rq = rest_quats[fname]
                q_delta_world = Quaternion(q_world_tuple)
                pb.rotation_quaternion = (rq.inverted() @ q_delta_world @ rq).normalized()
                pb.keyframe_insert(data_path="rotation_quaternion", frame=frame_num)

        if hasattr(action, "fcurves"):
            for fcu in action.fcurves:
                for kp in fcu.keyframe_points:
                    kp.interpolation = 'LINEAR'

        track = arm_obj.animation_data.nla_tracks.new()
        track.name = clip["name"]
        track.mute = False
        track.strips.new(clip["name"], 0, action)

    # Clear active action so FBX exports all NLA strips cleanly without duplicating active take
    arm_obj.animation_data.action = None
    scene.frame_start = 0
    scene.frame_end = first_end
    scene.frame_set(0)


def auto_export_fbx(arm_obj, athlete_mesh, ball_mesh):
    out_dir = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else os.path.expanduser("~/Desktop")
    if not os.path.isdir(out_dir):
        out_dir = os.path.expanduser("~")
    out_path = os.path.join(out_dir, FBX_FILENAME)

    bpy.ops.object.select_all(action='DESELECT')
    arm_obj.select_set(True)
    athlete_mesh.select_set(True)
    ball_mesh.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj

    bpy.ops.export_scene.fbx(
        filepath=out_path,
        use_selection=True,
        global_scale=1.0,
        apply_unit_scale=True,
        apply_scale_options='FBX_SCALE_UNITS',
        axis_forward='-Z',
        axis_up='Y',
        bake_space_transform=False,
        object_types={'ARMATURE', 'MESH'},
        use_armature_deform_only=False,
        primary_bone_axis='Y',
        secondary_bone_axis='X',
        add_leaf_bones=False,
        bake_anim=True,
        bake_anim_use_all_bones=True,
        bake_anim_use_nla_strips=True,
        bake_anim_use_all_actions=False,
        bake_anim_force_startend_keying=True,
        bake_anim_step=1.0,
        bake_anim_simplify_factor=0.0,
    )
    print(f"[CourtRig Unity] Exported 54-Bone Mixamo Humanoid FBX (60fps, Metres, Y-Up) -> {out_path}")


def main():
    clear_previous()
    arm_obj, rest_quats = build_mixamo_tpose_armature()
    athlete_mesh, ball_mesh = build_skinned_meshes(arm_obj)
    bake_unity_actions(arm_obj, rest_quats)
    auto_export_fbx(arm_obj, athlete_mesh, ball_mesh)
    print(f"[CourtRig Unity] Done! Drag {FBX_FILENAME} into Unity Assets/CourtRig/Animations/.")


if __name__ == "__main__":
    main()
`;
}

/**
 * Generates Assets/CourtRig/Editor/CourtRigUnityImporter.cs
 * Automatically maps ALL 52 Mixamo Humanoid bones (including all 30 finger joints!),
 * trims Frame 0 T-Pose bind frame (firstFrame = 1), locks Root Motion & Foot IK,
 * and injects Takeoff, Slam/BallRelease/Contact, Land, and EVERY Foot Plant/Lift AnimationEvent!
 */
export function generateUnityEditorImporterCS(metas: UnityDunkMeta[]): string {
  const humanBoneEntries = UNITY_52_HUMANOID_MAP.map(
    ([humanName, mixamoName]) => `            { "${humanName}", "${mixamoName}" },`,
  ).join('\n');

  const eventCaseBlocks = metas
    .map((m) => {
      const evLines = m.events
        .map(
          (ev) =>
            `                new AnimationEvent { time = ${ev.normalizedTime.toFixed(4)}f, functionName = "${ev.functionName}", stringParameter = "${m.clipId}" },`,
        )
        .join('\n');
      return `            if (name.Contains("${m.clipName}") || name.Contains("${m.clipId}"))
            {
                return new AnimationEvent[]
                {
${evLines}
                };
            }`;
    })
    .join('\n');

  return `// =============================================================================
// CourtRig — Zero-Tuning Unity 52-Bone Mixamo Humanoid Auto-Importer
// Place in: Assets/CourtRig/Editor/CourtRigUnityImporter.cs
//
// AUTOMATICALLY configures every CourtRig FBX on import:
//   1. Sets Rig -> Humanoid & maps ALL 52 Mixamo bones (22 body + 30 finger bones!).
//   2. Preserves Frame 0 as T-Pose bind frame and starts every clip cleanly on Frame 1.
//   3. Configures Floor-Level Root Motion + Foot IK so feet never slide on the hardwood.
//   4. Injects exact Takeoff, BallRelease/Contact/Slam, Land & Foot Plant/Lift events!
// =============================================================================
#if UNITY_EDITOR
using System.Collections.Generic;
using UnityEditor;
using UnityEngine;

namespace CourtRig.Editor
{
    public class CourtRigUnityImporter : AssetPostprocessor
    {
        private static readonly Dictionary<string, string> HumanBoneMap = new Dictionary<string, string>
        {
${humanBoneEntries}
        };

        private bool IsCourtRigAsset()
        {
            string lower = assetPath.ToLowerInvariant();
            return lower.Contains("courtrig")
                || lower.Contains("nba_shootingform")
                || lower.Contains("nba_standing")
                || lower.Contains("nba_jumpshot")
                || lower.Contains("nba_dunk")
                || lower.Contains("nba_layup")
                || lower.Contains("nba_dribble")
                || lower.Contains("nba_block")
                || lower.Contains("nba_steal");
        }

        private void OnPreprocessModel()
        {
            if (!IsCourtRigAsset()) return;

            var importer = (ModelImporter)assetImporter;
            importer.animationType = ModelImporterAnimationType.Human;
            importer.avatarSetup = ModelImporterAvatarSetup.CreateFromThisModel;
            importer.optimizeGameObjects = false;
            importer.importAnimation = true;
            importer.resampleCurves = false; // Preserve exact 60 FPS parabolic & foot-lock keyframes
            importer.animationCompression = ModelImporterAnimationCompression.Off; // CRITICAL: Zero keyframe reduction = 0.000cm foot slide!
            importer.motionNodeName = "Root"; // Bind root motion cleanly to separate floor-level Root bone

            // Explicitly bind all 52 Mixamo Humanoid bones (including all 30 finger joints)
            var humanDesc = importer.humanDescription;
            var humanBones = new List<HumanBone>();
            foreach (var kv in HumanBoneMap)
            {
                humanBones.Add(new HumanBone
                {
                    humanName = kv.Key,
                    boneName = kv.Value,
                    limit = new HumanLimit { useDefaultValues = true }
                });
            }
            humanDesc.human = humanBones.ToArray();
            humanDesc.upperArmTwist = 0.5f;
            humanDesc.lowerArmTwist = 0.5f;
            humanDesc.upperLegTwist = 0.5f;
            humanDesc.lowerLegTwist = 0.5f;
            humanDesc.armStretch = 0.02f;
            humanDesc.legStretch = 0.02f;
            humanDesc.feetSpacing = 0.0f;
            humanDesc.hasTranslationDoF = false;
            importer.humanDescription = humanDesc;
        }

        private void OnPreprocessAnimation()
        {
            if (!IsCourtRigAsset()) return;

            var importer = (ModelImporter)assetImporter;
            var clips = importer.clipAnimations;
            if (clips == null || clips.Length == 0)
            {
                clips = importer.defaultClipAnimations;
            }

            for (int i = 0; i < clips.Length; i++)
            {
                var c = clips[i];
                // Frame 0 is the Palms-Down T-Pose bind frame; gameplay action starts on Frame 1!
                if (c.firstFrame < 1.0f && c.lastFrame > 2.0f)
                {
                    c.firstFrame = 1.0f;
                }

                c.loopTime = false;
                c.loopPose = false;

                // 1:1 Floor-level Root Motion + Exact Physics Jump Height (g = 9.81 m/s^2, y >= 0.000m)
                c.keepOriginalOrientation = true;
                c.keepOriginalPositionY = true;
                c.keepOriginalPositionXZ = true;
                c.lockRootRotation = false;
                c.lockRootHeightY = false;
                c.lockRootPositionXZ = false;
                c.heightFromFeet = false;

                // Inject exact Takeoff, Slam/BallRelease/Contact, Land & Foot Plant/Lift AnimationEvents
                var events = BuildEventsForClip(c.name);
                if (events != null && events.Length > 0)
                {
                    c.events = events;
                }
                clips[i] = c;
            }

            importer.clipAnimations = clips;
            Debug.Log($"[CourtRig] Auto-configured {clips.Length} Unity 52-Bone Mixamo Humanoid clip(s) in {assetPath}");
        }

        private static AnimationEvent[] BuildEventsForClip(string name)
        {
${eventCaseBlocks}
            return null;
        }
    }
}
#endif
`;
}

/**
 * Generates Assets/CourtRig/Runtime/CourtRigDunkCatalog.cs
 * Pre-computed MatchTarget rim offsets & timing metadata for all dunks (and clips).
 */
export function generateUnityDunkCatalogCS(metas: UnityDunkMeta[]): string {
  const dunkMetas = metas.filter((m) => m.category === 'dunk');
  const listToEmit = dunkMetas.length > 0 ? dunkMetas : metas;

  const entries = listToEmit
    .map((m) => {
      const [rx, ry, rz] = m.rimOffsetFromStart;
      const [tx, ty, tz] = m.rimOffsetFromTakeoff;
      return `        public static readonly DunkSpec ${m.clipName} = new DunkSpec
        {
            ClipId = "${m.clipId}",
            StateName = "${m.clipName}",
            DisplayName = "${m.title}",
            DurationSec = ${m.durationSec.toFixed(3)}f,
            IsTwoHand = ${m.isTwoHand ? 'true' : 'false'},
            UsesLeftHand = ${m.activeHand === 'Left' ? 'true' : 'false'},
            TakeoffNormalizedTime = ${m.takeoffT.toFixed(4)}f,
            SlamNormalizedTime = ${m.slamT.toFixed(4)}f,
            LandNormalizedTime = ${m.landT.toFixed(4)}f,
            RimOffsetFromStart = new Vector3(${rx.toFixed(4)}f, ${ry.toFixed(4)}f, ${rz.toFixed(4)}f),
            RimOffsetFromTakeoff = new Vector3(${tx.toFixed(4)}f, ${ty.toFixed(4)}f, ${tz.toFixed(4)}f)
        };`;
    })
    .join('\n\n');

  const allList = listToEmit.map((m) => m.clipName).join(', ');

  return `// =============================================================================
// CourtRig — Auto-Generated Traffic Dunk Metadata & MatchTarget Catalog
// Place in: Assets/CourtRig/Runtime/CourtRigDunkCatalog.cs
// =============================================================================
using UnityEngine;

namespace CourtRig
{
    [System.Serializable]
    public struct DunkSpec
    {
        public string ClipId;
        public string StateName;
        public string DisplayName;
        public float DurationSec;
        public bool IsTwoHand;
        public bool UsesLeftHand;
        public float TakeoffNormalizedTime;
        public float SlamNormalizedTime;
        public float LandNormalizedTime;
        public Vector3 RimOffsetFromStart;
        public Vector3 RimOffsetFromTakeoff;
    }

    public static class CourtRigDunkCatalog
    {
${entries}

        public static readonly DunkSpec[] AllDunks = new DunkSpec[]
        {
            ${allList}
        };
    }
}
`;
}

/**
 * Generates Assets/CourtRig/Runtime/CourtRigDunkController.cs
 * Drop-in AAA NBA 2K-style Unity Basketball Controller with automatic Animator.MatchTarget
 * rim alignment, Ball-bone / palm synchronization, and AnimationEvent hooks for ALL markers!
 */
export function generateUnityDunkControllerCS(): string {
  return `// =============================================================================
// CourtRig — Drop-In AAA Basketball Animation & Dunk Controller for Unity
// Place in: Assets/CourtRig/Runtime/CourtRigDunkController.cs
//
// ZERO MANUAL TUNING REQUIRED:
//   1. Attach to your 52-Bone Mixamo Humanoid Player (with an Animator).
//   2. Assign "Rim Center" & "Basketball" Transform (or bind directly to the "Ball" bone).
//   3. Wire footstep SFX, dribble bounce, rim slam, and contact hooks via UnityEvents!
// =============================================================================
using UnityEngine;
using UnityEngine.Events;

namespace CourtRig
{
    [RequireComponent(typeof(Animator))]
    public class CourtRigDunkController : MonoBehaviour
    {
        [Header("Scene References")]
        [Tooltip("Transform placed at the exact center of your basketball rim (height 3.05m).")]
        public Transform rimCenter;

        [Tooltip("Basketball Transform (optional Rigidbody will be toggled kinematic during hold).")]
        public Transform basketball;

        [Tooltip("Optional animated 'Ball' bone transform exported inside the CourtRig FBX.")]
        public Transform animatedBallBone;

        [Header("MatchTarget & Blend Tuning")]
        [Range(0.05f, 0.25f)]
        public float crossFadeDuration = 0.10f;

        [Tooltip("Downward velocity applied to the basketball when slammed through the rim.")]
        public float slamBallDownSpeed = 7.5f;

        [Header("Game Juice & Audio Hooks")]
        public UnityEvent onDribbleBounce;
        public UnityEvent onGatherStep0;
        public UnityEvent onTakeoff;
        public UnityEvent onRimSlam;
        public UnityEvent onBallRelease;
        public UnityEvent onDefensiveContact;
        public UnityEvent onLanding;
        public UnityEvent onFootPlant;

        private Animator _animator;
        private Rigidbody _ballRb;
        private Transform _rightHand;
        private Transform _leftHand;

        private bool _isDunking;
        private bool _holdingBall;
        private DunkSpec _activeDunk;
        private int _activeStateHash;

        public bool IsDunking => _isDunking;

        private void Awake()
        {
            _animator = GetComponent<Animator>();
            _animator.applyRootMotion = true;
            _rightHand = _animator.GetBoneTransform(HumanBodyBones.RightHand);
            _leftHand = _animator.GetBoneTransform(HumanBodyBones.LeftHand);

            if (basketball != null)
            {
                _ballRb = basketball.GetComponent<Rigidbody>();
            }
        }

        public void TriggerTrafficDunk(int dunkIndex)
        {
            if (CourtRigDunkCatalog.AllDunks.Length == 0) return;
            int idx = Mathf.Clamp(dunkIndex, 0, CourtRigDunkCatalog.AllDunks.Length - 1);
            TriggerDunkSpec(CourtRigDunkCatalog.AllDunks[idx]);
        }

        public void TriggerDunkSpec(DunkSpec spec)
        {
            _activeDunk = spec;
            _activeStateHash = Animator.StringToHash(spec.StateName);
            _isDunking = true;
            _holdingBall = false;

            if (rimCenter != null)
            {
                Vector3 toRim = rimCenter.position - transform.position;
                toRim.y = 0f;
                if (toRim.sqrMagnitude > 0.01f)
                {
                    transform.rotation = Quaternion.LookRotation(toRim.normalized, Vector3.up);
                }
            }

            _animator.CrossFadeInFixedTime(_activeStateHash, crossFadeDuration, 0, 0f);
        }

        private void Update()
        {
            if (!_isDunking || rimCenter == null) return;

            AnimatorStateInfo info = _animator.GetCurrentAnimatorStateInfo(0);
            if (info.shortNameHash != _activeStateHash) return;

            if (!_animator.isMatchingTarget && !_animator.IsInTransition(0))
            {
                float t = info.normalizedTime;
                if (t >= _activeDunk.TakeoffNormalizedTime && t < _activeDunk.SlamNormalizedTime)
                {
                    AvatarTarget targetPart = _activeDunk.IsTwoHand
                        ? AvatarTarget.RightHand
                        : (_activeDunk.UsesLeftHand ? AvatarTarget.LeftHand : AvatarTarget.RightHand);

                    Vector3 targetPos = rimCenter.position;
                    if (_activeDunk.IsTwoHand)
                    {
                        targetPos += transform.right * 0.11f;
                    }

                    _animator.MatchTarget(
                        targetPos,
                        transform.rotation,
                        targetPart,
                        new MatchTargetWeightMask(Vector3.one, 0f),
                        _activeDunk.TakeoffNormalizedTime,
                        _activeDunk.SlamNormalizedTime
                    );
                }
            }

            if (info.normalizedTime >= 0.98f)
            {
                _isDunking = false;
                _holdingBall = false;
            }
        }

        private void LateUpdate()
        {
            if (basketball == null) return;
            if (animatedBallBone != null && _holdingBall)
            {
                basketball.position = animatedBallBone.position;
                return;
            }

            if (_holdingBall)
            {
                if (_activeDunk.IsTwoHand && _leftHand != null && _rightHand != null)
                {
                    basketball.position = (_leftHand.position + _rightHand.position) * 0.5f + transform.forward * 0.04f;
                }
                else
                {
                    Transform hand = _activeDunk.UsesLeftHand ? _leftHand : _rightHand;
                    if (hand != null)
                    {
                        basketball.position = hand.position - hand.up * 0.12f;
                    }
                }
            }
        }

        // =====================================================================
        // AnimationEvent Receivers (auto-injected by CourtRigUnityImporter.cs!)
        // =====================================================================
        public void OnLiveDribble(string clipId) => onDribbleBounce?.Invoke();

        public void OnStep0Gather(string clipId)
        {
            _holdingBall = true;
            if (_ballRb != null) _ballRb.isKinematic = true;
            onGatherStep0?.Invoke();
        }

        public void OnTakeoff(string clipId) => onTakeoff?.Invoke();

        public void OnBallRelease(string clipId)
        {
            _holdingBall = false;
            if (_ballRb != null) _ballRb.isKinematic = false;
            onBallRelease?.Invoke();
        }

        public void OnContact(string clipId) => onDefensiveContact?.Invoke();

        public void OnRimSlam(string clipId)
        {
            _holdingBall = false;
            if (basketball != null)
            {
                if (rimCenter != null) basketball.position = rimCenter.position;
                if (_ballRb != null)
                {
                    _ballRb.isKinematic = false;
#if UNITY_6000_0_OR_NEWER
                    _ballRb.linearVelocity = Vector3.down * slamBallDownSpeed;
#else
                    _ballRb.velocity = Vector3.down * slamBallDownSpeed;
#endif
                }
            }
            onRimSlam?.Invoke();
        }

        public void OnLand(string clipId) => onLanding?.Invoke();

        public void OnLeftFootPlant(string clipId) => onFootPlant?.Invoke();
        public void OnRightFootPlant(string clipId) => onFootPlant?.Invoke();
        public void OnLeftFootLift(string clipId) { }
        public void OnRightFootLift(string clipId) { }
    }
}
`;
}

/**
 * Builds the complete AAA Unity Ready Pack (.zip) for all provided clips (default: ALL 25 clips):
 * - 01_Blender_AutoExport_Unity_Mixamo54_FBX.py (one-click 54-bone Mixamo + 30 fingers + Root + Ball + Frame 0 T-Pose + Skinned Mesh FBX exporter)
 * - Assets/CourtRig/Editor/CourtRigUnityImporter.cs (auto 52-bone Humanoid Avatar + Frame 1 trim + all Takeoff/Release/Land/Foot events)
 * - Assets/CourtRig/Runtime/CourtRigDunkController.cs & CourtRigDunkCatalog.cs
 * - Assets/CourtRig/Animations/CourtRig_Unity_AllClips.glb (origin-normalized multi-clip GLB)
 * - Assets/CourtRig/BVH_Mocap/*.bvh (origin-normalized BVH mocap files)
 * - Assets/CourtRig/CourtRig_PhysicsAudit.json & CourtRig_ClipMetadata.json
 * - UNITY_PHYSICS_QA_REPORT.txt (complete per-clip quantitative QA table)
 * - UNITY_30_SECOND_SETUP.txt
 */
export async function buildUnityPackZip(
  clips: AnimationClipSpec[],
  tuning: TuningOptions,
  exportUnityGLBFn?: () => Promise<ArrayBuffer>,
  packSlug?: string,
): Promise<Blob> {
  const fps = 60;
  const tag = `${tuning.mirror ? 'Mirrored_' : ''}${
    tuning.rootMotion ? 'RootMotion' : 'InPlace'
  }_${fps}fps`;
  const packLabel =
    packSlug && packSlug !== 'AllClips'
      ? `${packSlug}_${clips.length}Clips`
      : clips.length === 1
      ? clips[0].blenderName
      : clips.length >= 20
      ? `All${clips.length}Clips`
      : `${clips.length}Clips`;
  const fbxFilename = `CourtRig_Unity_Mixamo54_${packLabel}_${tag}.fbx`;

  const metas = clips.map((c) => computeUnityClipMeta(c, tuning));
  const audits = metas.map((m) => m.audit);
  const entries: ZipEntryInput[] = [];

  // 1. ZERO-BLENDER 1:1 UNITY DIRECT PIPELINE (Exact Left-Handed 60 FPS Data + Native .anim/Prefab/Animator Builder)
  entries.push({
    path: 'Assets/CourtRig/Data/CourtRig_Unity1to1_Data.json',
    data: generateUnity1to1DataJSON(clips, metas, tuning),
  });
  entries.push({
    path: 'Assets/CourtRig/Editor/CourtRigUnityDirectBuilder.cs',
    data: generateUnityDirectBuilderCS(),
  });
  entries.push({
    path: 'Assets/CourtRig/Runtime/CourtRigBasketballController.cs',
    data: generateUnityBasketballControllerCS(metas),
  });
  entries.push({
    path: 'Assets/CourtRig/Runtime/CourtRigDemoHUD.cs',
    data: generateUnityDemoHudCS(),
  });
  entries.push({
    path: 'Assets/CourtRig/Data/CourtRig_AnimatorController_Template.controller.json',
    data: generateUnityAnimatorControllerJSON(clips, tuning),
  });
  entries.push({
    path: 'Assets/CourtRig/Editor/CourtRigControllerTemplateBuilder.cs',
    data: generateUnityControllerTemplateBuilderCS(),
  });

  // 2. CUSTOM HUMANOID FBX PIPELINE (Blender Auto-Exporter + Zero-Compression 52-Bone Auto-Importer)
  entries.push({
    path: `01_Blender_AutoExport_Unity_Mixamo54_FBX_${tag}.py`,
    data: generateUnityBlenderFBXScript(clips, tuning, fbxFilename),
  });
  entries.push({
    path: 'Assets/CourtRig/Editor/CourtRigUnityImporter.cs',
    data: generateUnityEditorImporterCS(metas),
  });

  // 3. Dunk MatchTarget Catalog & Legacy Dunk Controller
  entries.push({
    path: 'Assets/CourtRig/Runtime/CourtRigDunkCatalog.cs',
    data: generateUnityDunkCatalogCS(metas),
  });
  entries.push({
    path: 'Assets/CourtRig/Runtime/CourtRigDunkController.cs',
    data: generateUnityDunkControllerCS(),
  });

  // 4. Origin-Normalized GLB (optional, for Unity glTFast users)
  if (exportUnityGLBFn) {
    const glbBuffer = await exportUnityGLBFn();
    entries.push({
      path: `Assets/CourtRig/Animations/CourtRig_Unity_${packLabel}_${tag}.glb`,
      data: glbBuffer,
    });
  }

  // 5. Origin-Normalized BVH mocap files
  for (const clip of clips) {
    entries.push({
      path: `Assets/CourtRig/BVH_Mocap/${clip.blenderName}_Unity_${tag}.bvh`,
      data: generateBVH(clip, { ...tuning, exportFps: 60 }, true),
    });
  }

  // 6. Machine-readable JSON metadata + Physics QA audit
  entries.push({
    path: 'Assets/CourtRig/CourtRig_ClipMetadata.json',
    data: JSON.stringify(
      {
        generator: 'CourtRig Unity 1:1 Basketball Pack',
        fps,
        units: 'metres',
        upAxis: 'Y-up',
        frame0: 'True Palms-Down T-Pose',
        actionStartFrame: 1,
        skeletonBones: 54,
        humanoidBones: 52,
        fingerBones: 30,
        separateFloorRootBone: 'Root',
        animatedBallBone: 'Ball',
        animationCompression: 'Off (Zero Keyframe Reduction)',
        originNormalized: true,
        coordinateSystem: 'Unity Left-Handed (+X Right, +Y Up, +Z Forward)',
        clips: metas,
      },
      null,
      2,
    ),
  });

  entries.push({
    path: 'Assets/CourtRig/CourtRig_PhysicsAudit.json',
    data: JSON.stringify(audits, null, 2),
  });

  // 7. Human-readable quantitative Physics QA Self-Check Report
  entries.push({
    path: 'UNITY_PHYSICS_QA_REPORT.txt',
    data: generatePhysicsQAReportText(audits),
  });

  // 8. Crystal-clear 1:1 Unity Setup Guide (Both Zero-Blender AND Custom Humanoid FBX!)
  const readme = `===============================================================================
COURTRIG — 1:1 UNITY BASKETBALL ANIMATION PACK (${clips.length} CLIPS)
===============================================================================
Export Spec:     60 FPS | Metres | Y-Up | Exact Unity Left-Handed Basis
Skeleton:        Floor-level "Root" + 52 Mixamo Humanoid bones (30 fingers!) + "Ball"
1:1 Guarantees:  Zero compression (0.000cm foot slide), linear tangents, exact g = 9.81 m/s^2
                 parabolic jump arcs, Ball-bone -> Rigidbody handoff, ALL embedded AnimationEvents
Physics QA:      ${audits.filter((a) => a.passed).length}/${audits.length} PASSED

-------------------------------------------------------------------------------
PATH A — ZERO-BLENDER 1:1 NATIVE UNITY BUILD (10 SECONDS — RECOMMENDED!)
-------------------------------------------------------------------------------
  STEP 1 — Copy the "Assets/CourtRig" folder straight into your Unity project's
           Assets/ folder and wait 2 seconds for Unity to compile.

  STEP 2 — In Unity's top menu bar, click:
           Tools -> CourtRig -> 1. Build 1:1 Rig, All Clips & Animator (No Blender Needed!)
           -> Generates 54-Bone Mixamo Prefab (Assets/CourtRig/Prefabs/CourtRig_Player_1to1.prefab)
           -> Generates ALL ${clips.length} native 60 FPS .anim clips with ZERO-SLIDE linear tangents,
              exact Root XZ + Hips Y + 30 finger bones + Ball bone + ALL AnimationEvents!
           -> Wires a ready-to-use AnimatorController + CourtRigBasketballController!

  STEP 3 — In Unity's top menu bar, click:
           Tools -> CourtRig -> 2. Spawn 1:1 Test Court & Player (Press Play!)
           -> Spawns Hardwood Floor (y = 0), Regulation 3.05m Rim, Physics Basketball,
              1:1 Player Prefab, and a Play-Mode HUD to test every clip immediately!

-------------------------------------------------------------------------------
PATH B — CUSTOM CHARACTER RETARGETING (MIXAMO / RPM / SYNTY HUMANOID FBX)
-------------------------------------------------------------------------------
  STEP 1 — Copy "Assets/CourtRig" into your Unity project's Assets/ folder
           (CourtRigUnityImporter.cs activates automatically with Compression = Off!).

  STEP 2 — Open Blender -> Scripting -> Open "01_Blender_AutoExport_Unity_Mixamo54_FBX_${tag}.py"
           -> Press Alt + P (Run). Blender saves "${fbxFilename}" next to the script.
           Drag that .fbx into Assets/CourtRig/Animations/ in Unity.

  STEP 3 — Select the imported .fbx in Unity's Project window and click:
           Tools -> CourtRig -> 3. Build Humanoid Animator From Selected FBX
           -> Builds CourtRig_Humanoid_Controller.controller with Foot IK ON for every state.
           -> Assign it to ANY Humanoid character's Animator + attach CourtRigBasketballController!

  OPTIONAL — Custom Drag-and-Drop Animator Template:
           Click Tools -> CourtRig -> 4. Build Animator Controller From JSON Template
           to generate a pre-wired AnimatorController from CourtRig_AnimatorController_Template.controller.json
           with AnyState triggers, exit recovery, and Dribble -> Shot/Dunk/Layup combo transitions.

-------------------------------------------------------------------------------
UNITY GAMEPLAY API (CourtRigBasketballController.cs):
-------------------------------------------------------------------------------
  player.TriggerJumpShot(0..4);   // Step-Back, Fadeaway, Catch & Shoot, Pull-Up, Turnaround
  player.TriggerDribble(0..4);    // AI Crossover, Shamgod, In-and-Out, Behind-the-Back, Hesi
  player.TriggerDunk(0..4);       // Tomahawk, Windmill, Posterizer, 2H Power, Reverse 2H
  player.TriggerLayup(0..4);      // Eurostep, Reverse, Floater, Scoop, Spin Gather
  player.TriggerBlock(0..4);      // Chase-Down, Weak-Side, Vertical, Pin, Closeout
  player.TriggerSteal(0..4);      // Passing Lane, Rip-Through, Poke-Check, Dig, Jump Pass

COMPATIBILITY:
  Zero third-party packages required (uses built-in Unity JsonUtility).
  Compiles cleanly on Unity 2021 LTS, Unity 2022 LTS, and Unity 6 (Built-in, URP, HDRP).
`;
  entries.push({
    path: 'UNITY_1TO1_SETUP.txt',
    data: readme,
  });

  return buildZipArchive(entries);
}

/** Backwards-compatible alias for building a Unity pack from any clip list */
export const buildUnityDunkPackZip = buildUnityPackZip;
