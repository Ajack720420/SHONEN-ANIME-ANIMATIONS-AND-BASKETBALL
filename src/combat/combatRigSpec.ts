import * as THREE from 'three';
import { BoneName, Vec3Tuple } from '../animation/rigSpec';

export type LimbCode = 'RH' | 'LH' | 'RF' | 'LF' | 'RK' | 'LK' | 'HD';

export type CombatHandPose = 'tightFist' | 'openPalm' | 'knifeHand' | 'guardReady';

export type CombatEasing = 'lin' | 'in2' | 'out2' | 'out3' | 'io2' | 'back' | 'hold';

export type CombatCategoryId =
  | 'gunslinger'
  | 'quincy'
  | 'soulreaper'
  | 'shinobi'
  | 'zclassic'
  | 'blitz'
  | 'brawler'
  | 'heavy'
  | 'finisher'
  | 'special'
  | 'all';

export type CombatCameraPresetId = 'broadcast' | 'side' | 'overShoulder' | 'front' | 'topReach';

export interface CombatBoneDef {
  name: BoneName;
  parent: BoneName | null;
  /** Local offset from parent in meters (Three.js: +X Character Left, +Y Up, +Z Forward) */
  offset: Vec3Tuple;
  /** Visual bone tip offset for bone overlay */
  tipOffset?: Vec3Tuple;
}

/**
 * Exact 1.75m Shonen martial-arts humanoid skeleton (22 core body bones).
 * Hip height U = 0.95m; feet/sneaker soles sit flush at y = 0.00m:
 *   Hips (0.95) -> UpLeg (-0.04) -> Leg (-0.43) -> Foot (-0.41) -> ToeBase (-0.07) = 0.00m!
 * Arms are hanging along -Y in Three.js viewport rest pose (I-pose), and converted
 * analytically into a true Mixamo Palms-Down T-Pose during Blender/Unity FBX export.
 */
export const COMBAT_HIP_HEIGHT_U = 0.95;

export const COMBAT_BONE_DEFS: CombatBoneDef[] = [
  { name: 'Hips', parent: null, offset: [0, 0.95, 0] },
  { name: 'Spine', parent: 'Hips', offset: [0, 0.11, 0] },
  { name: 'Spine1', parent: 'Spine', offset: [0, 0.14, 0] },
  { name: 'Spine2', parent: 'Spine1', offset: [0, 0.15, 0] },
  { name: 'Neck', parent: 'Spine2', offset: [0, 0.14, 0.01] },
  { name: 'Head', parent: 'Neck', offset: [0, 0.095, 0.01], tipOffset: [0, 0.19, 0] },

  { name: 'LeftShoulder', parent: 'Spine2', offset: [0.065, 0.115, 0] },
  { name: 'LeftArm', parent: 'LeftShoulder', offset: [0.135, -0.015, 0] },
  { name: 'LeftForeArm', parent: 'LeftArm', offset: [0, -0.28, 0] },
  { name: 'LeftHand', parent: 'LeftForeArm', offset: [0, -0.255, 0], tipOffset: [0, -0.17, 0] },

  { name: 'RightShoulder', parent: 'Spine2', offset: [-0.065, 0.115, 0] },
  { name: 'RightArm', parent: 'RightShoulder', offset: [-0.135, -0.015, 0] },
  { name: 'RightForeArm', parent: 'RightArm', offset: [0, -0.28, 0] },
  { name: 'RightHand', parent: 'RightForeArm', offset: [0, -0.255, 0], tipOffset: [0, -0.17, 0] },

  { name: 'LeftUpLeg', parent: 'Hips', offset: [0.098, -0.04, 0] },
  { name: 'LeftLeg', parent: 'LeftUpLeg', offset: [0, -0.43, 0] },
  { name: 'LeftFoot', parent: 'LeftLeg', offset: [0, -0.41, 0] },
  { name: 'LeftToeBase', parent: 'LeftFoot', offset: [0, -0.07, 0.13], tipOffset: [0, 0, 0.09] },

  { name: 'RightUpLeg', parent: 'Hips', offset: [-0.098, -0.04, 0] },
  { name: 'RightLeg', parent: 'RightUpLeg', offset: [0, -0.43, 0] },
  { name: 'RightFoot', parent: 'RightLeg', offset: [0, -0.41, 0] },
  { name: 'RightToeBase', parent: 'RightFoot', offset: [0, -0.07, 0.13], tipOffset: [0, 0, 0.09] },
];

export const COMBAT_BONE_MAP: Record<BoneName, CombatBoneDef> = COMBAT_BONE_DEFS.reduce(
  (acc, def) => {
    acc[def.name] = def;
    return acc;
  },
  {} as Record<BoneName, CombatBoneDef>,
);

/** Distance from Wrist (LeftHand/RightHand) to MiddleProximal fist knuckle along local -Y */
export const COMBAT_KNUCKLE_OFFSET_Y = -0.092;

/** Distance from Ankle (LeftFoot/RightFoot) to forefoot strike pad */
export const COMBAT_FOOT_STRIKE_OFFSET: Vec3Tuple = [0, -0.045, 0.155];

/** Shared Zanpakuto socket mount pitch (rad around local +X) & mono-uchi cutting sweet-spot distance (m) */
export const COMBAT_SWORD_SOCKET_ROT_X = 0.48;
export const COMBAT_SWORD_SWEETSPOT_Z = 0.68;
export const COMBAT_SWORD_LOWER_HILT_OFFSET = 0.155;

export interface MixamoFingerBoneDef {
  name: string;
  parent: string;
  side: 'L' | 'R';
  finger: 'Thumb' | 'Index' | 'Middle' | 'Ring' | 'Pinky';
  segment: 1 | 2 | 3;
  /** Local offset in Three.js TRUE Palms-Down T-Pose (+X Left, +Y Up, +Z Forward) */
  tPoseOffsetThree: Vec3Tuple;
  /** Tip offset in Three.js TRUE Palms-Down T-Pose for leaf bone tail */
  tPoseTipThree: Vec3Tuple;
}

/**
 * Generates all 30 standard Mixamo Humanoid finger bones (5 fingers x 3 joints x 2 hands)
 * in TRUE Palms-Down T-Pose:
 *   - Left hand extends toward +X, palm down (-Y), thumb forward (+Z)
 *   - Right hand extends toward -X, palm down (-Y), thumb forward (+Z)
 */
export const COMBAT_FINGER_DEFS: MixamoFingerBoneDef[] = (() => {
  const defs: MixamoFingerBoneDef[] = [];
  const specs: Array<{
    finger: 'Thumb' | 'Index' | 'Middle' | 'Ring' | 'Pinky';
    baseX: number;
    baseY: number;
    baseZ: number;
    segLens: [number, number, number];
    isThumb?: boolean;
  }> = [
    { finger: 'Thumb', baseX: 0.036, baseY: -0.012, baseZ: 0.036, segLens: [0.032, 0.026, 0.022], isThumb: true },
    { finger: 'Index', baseX: 0.088, baseY: 0.002, baseZ: 0.028, segLens: [0.034, 0.024, 0.019] },
    { finger: 'Middle', baseX: 0.092, baseY: 0.003, baseZ: 0.006, segLens: [0.037, 0.026, 0.020] },
    { finger: 'Ring', baseX: 0.088, baseY: 0.002, baseZ: -0.016, segLens: [0.034, 0.024, 0.019] },
    { finger: 'Pinky', baseX: 0.082, baseY: 0.0, baseZ: -0.036, segLens: [0.028, 0.020, 0.017] },
  ];

  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? 1 : -1;
    const prefix = side === 'L' ? 'mixamorig:LeftHand' : 'mixamorig:RightHand';
    const handParent = side === 'L' ? 'mixamorig:LeftHand' : 'mixamorig:RightHand';

    for (const f of specs) {
      for (const seg of [1, 2, 3] as const) {
        const name = `${prefix}${f.finger}${seg}`;
        const parent = seg === 1 ? handParent : `${prefix}${f.finger}${seg - 1}`;
        const prevLen = seg === 1 ? 0 : f.segLens[seg - 2];
        const curLen = f.segLens[seg - 1];

        let tPoseOffsetThree: Vec3Tuple;
        let tPoseTipThree: Vec3Tuple;
        if (f.isThumb) {
          tPoseOffsetThree =
            seg === 1
              ? [sign * f.baseX, f.baseY, f.baseZ]
              : [sign * prevLen * 0.68, -prevLen * 0.14, prevLen * 0.72];
          tPoseTipThree = [sign * curLen * 0.68, -curLen * 0.14, curLen * 0.72];
        } else {
          tPoseOffsetThree =
            seg === 1 ? [sign * f.baseX, f.baseY, f.baseZ] : [sign * prevLen, 0, 0];
          tPoseTipThree = [sign * curLen, 0, 0];
        }

        defs.push({
          name,
          parent,
          side,
          finger: f.finger,
          segment: seg,
          tPoseOffsetThree,
          tPoseTipThree,
        });
      }
    }
  }
  return defs;
})();

/**
 * Computes exact Three.js world-space T-Pose head/tail coordinates for all 52 Mixamo bones
 * (22 body + 30 fingers). Rooted directly at mixamorig:Hips (NO floor Root, NO Ball bone).
 */
export interface Mixamo52BoneRestSpec {
  name: string;
  parent: string | null;
  headThree: Vec3Tuple;
  tailThree: Vec3Tuple;
}

export const COMBAT_52_REST_SPECS: Mixamo52BoneRestSpec[] = (() => {
  // Body bone offsets in TRUE Palms-Down T-Pose (Three.js: +X Left, +Y Up, +Z Forward)
  const tPoseBodyOffset = (name: BoneName, fallback: Vec3Tuple): Vec3Tuple => {
    switch (name) {
      case 'LeftForeArm':
        return [0.28, 0, 0];
      case 'LeftHand':
        return [0.255, 0, 0];
      case 'RightForeArm':
        return [-0.28, 0, 0];
      case 'RightHand':
        return [-0.255, 0, 0];
      default:
        return fallback;
    }
  };

  const headMap = new Map<string, Vec3Tuple>();
  const bodyChildren = new Map<string, Vec3Tuple[]>();

  for (const b of COMBAT_BONE_DEFS) {
    const mName = `mixamorig:${b.name}`;
    const pName = b.parent ? `mixamorig:${b.parent}` : null;
    const off = tPoseBodyOffset(b.name, b.offset);
    const pHead = pName ? headMap.get(pName)! : ([0, 0, 0] as Vec3Tuple);
    const head: Vec3Tuple = [pHead[0] + off[0], pHead[1] + off[1], pHead[2] + off[2]];
    headMap.set(mName, head);
    if (pName) {
      const list = bodyChildren.get(pName) ?? [];
      list.push(head);
      bodyChildren.set(pName, list);
    }
  }

  for (const f of COMBAT_FINGER_DEFS) {
    const pHead = headMap.get(f.parent)!;
    const head: Vec3Tuple = [
      pHead[0] + f.tPoseOffsetThree[0],
      pHead[1] + f.tPoseOffsetThree[1],
      pHead[2] + f.tPoseOffsetThree[2],
    ];
    headMap.set(f.name, head);
  }

  const specs: Mixamo52BoneRestSpec[] = [];

  for (const b of COMBAT_BONE_DEFS) {
    const mName = `mixamorig:${b.name}`;
    const pName = b.parent ? `mixamorig:${b.parent}` : null;
    const head = headMap.get(mName)!;
    let tail: Vec3Tuple;

    if (b.name === 'LeftHand') {
      tail = [head[0] + 0.092, head[1], head[2]];
    } else if (b.name === 'RightHand') {
      tail = [head[0] - 0.092, head[1], head[2]];
    } else if (b.name === 'Hips') {
      tail = headMap.get('mixamorig:Spine')!;
    } else if (b.name === 'Spine2') {
      tail = headMap.get('mixamorig:Neck')!;
    } else if (b.tipOffset) {
      tail = [
        head[0] + b.tipOffset[0],
        head[1] + b.tipOffset[1],
        head[2] + b.tipOffset[2],
      ];
    } else {
      const children = bodyChildren.get(mName);
      tail = children && children.length > 0 ? children[0] : [head[0], head[1] + 0.08, head[2]];
    }

    specs.push({ name: mName, parent: pName, headThree: head, tailThree: tail });
  }

  for (const f of COMBAT_FINGER_DEFS) {
    const head = headMap.get(f.name)!;
    const tail: Vec3Tuple = [
      head[0] + f.tPoseTipThree[0],
      head[1] + f.tPoseTipThree[1],
      head[2] + f.tPoseTipThree[2],
    ];
    specs.push({ name: f.name, parent: f.parent, headThree: head, tailThree: tail });
  }

  return specs;
})();

/**
 * Computes exact Three.js local T-Pose rotation quaternions for all 30 finger bones
 * for each CombatHandPose preset:
 *   - tightFist:   full knuckle & IP curl (~85-105°), thumb wrapped tightly across index/middle
 *   - openPalm:    extended splayed fingers (~8-15° natural spread, palm cocked open for ki cannon)
 *   - knifeHand:   flat locked straight karate-chop blade hand with thumb tucked tightly
 *   - guardReady:  compact semi-closed martial-arts guard fist (~55-68° curl)
 */
const _qFingerTmp = new THREE.Quaternion();
const _eFingerTmp = new THREE.Euler(0, 0, 0, 'XYZ');

export function getCombatFingerLocalQuatThree(
  def: MixamoFingerBoneDef,
  pose: CombatHandPose,
): [number, number, number, number] {
  const sign = def.side === 'L' ? 1 : -1;
  // In Palms-Down T-Pose (Left fingers along +X, palm down -Y, thumb +Z):
  // Curl fingers downward toward palm (-Y) = rotation around Z axis:
  //   Left hand (+X axis): -Z rotation curls +X toward -Y!
  //   Right hand (-X axis): +Z rotation curls -X toward -Y!
  const curlAxisSign = -sign;

  let curlDeg = 0;
  let spreadDeg = 0; // yaw around Y
  let thumbFoldXDeg = 0;

  if (def.finger === 'Thumb') {
    if (pose === 'tightFist') {
      curlDeg = def.segment === 1 ? 38 : def.segment === 2 ? 52 : 48;
      thumbFoldXDeg = def.segment === 1 ? 42 : 18;
      spreadDeg = def.segment === 1 ? -28 * sign : -10 * sign;
    } else if (pose === 'guardReady') {
      curlDeg = def.segment === 1 ? 26 : def.segment === 2 ? 36 : 30;
      thumbFoldXDeg = def.segment === 1 ? 28 : 12;
      spreadDeg = def.segment === 1 ? -18 * sign : -6 * sign;
    } else if (pose === 'knifeHand') {
      curlDeg = def.segment === 1 ? 24 : def.segment === 2 ? 32 : 20;
      thumbFoldXDeg = def.segment === 1 ? 34 : 10;
      spreadDeg = def.segment === 1 ? -24 * sign : 0;
    } else {
      // openPalm
      curlDeg = def.segment === 1 ? -8 : 4;
      thumbFoldXDeg = def.segment === 1 ? -10 : 0;
      spreadDeg = def.segment === 1 ? 18 * sign : 6 * sign;
    }
  } else {
    const fingerIdx =
      def.finger === 'Index' ? 0 : def.finger === 'Middle' ? 1 : def.finger === 'Ring' ? 2 : 3;

    if (pose === 'tightFist') {
      curlDeg = def.segment === 1 ? 86 + fingerIdx * 3 : def.segment === 2 ? 102 : 76;
      spreadDeg = (fingerIdx - 1.5) * -1.5 * sign;
    } else if (pose === 'guardReady') {
      curlDeg = def.segment === 1 ? 56 + fingerIdx * 3 : def.segment === 2 ? 68 : 48;
      spreadDeg = (fingerIdx - 1.5) * -1.0 * sign;
    } else if (pose === 'knifeHand') {
      curlDeg = def.segment === 1 ? 4 : def.segment === 2 ? 5 : 4;
      spreadDeg = (fingerIdx - 1.5) * -2.2 * sign; // pressed tight together
    } else {
      // openPalm: slight hyperextension/splay for ki palm cannon
      curlDeg = def.segment === 1 ? -8 : def.segment === 2 ? 6 : 5;
      spreadDeg = (1.5 - fingerIdx) * 8.5 * sign; // fanned outward
    }
  }

  const deg2rad = Math.PI / 180;
  _eFingerTmp.set(
    thumbFoldXDeg * deg2rad,
    spreadDeg * deg2rad,
    curlAxisSign * curlDeg * deg2rad,
    'XYZ',
  );
  _qFingerTmp.setFromEuler(_eFingerTmp).normalize();
  return [_qFingerTmp.x, _qFingerTmp.y, _qFingerTmp.z, _qFingerTmp.w];
}

export interface CombatTuningOptions {
  /** Multiplier on playback speed (0.75 - 1.35) */
  attackSpeed: number;
  /** Number of peak impact hold frames (1 - 5) */
  impactHoldFrames: number;
  /** Multiplier on anticipation wind-up coil (0.75 - 1.35) */
  anticipationCoil: number;
  /** False = Orthodox (left foot forward), True = Southpaw (mirrored left/right) */
  mirror: boolean;
}

export interface CombatViewportOptions {
  showBones: boolean;
  xrayBones: boolean;
  showTrail: boolean;
  showDummy: boolean;
  showReachRings: boolean;
  showSword: boolean;
  showBow: boolean;
  showPistols: boolean;
  showSwordIKHandle: boolean;
  swordLocked: boolean;
  cameraShake: boolean;
  hitstop: boolean;
  autoOrbit: boolean;
}

export interface ArmIKTarget {
  /** Target wrist/knuckle world position in Three.js meters */
  target: Vec3Tuple;
  /** World-space elbow pole direction hint */
  pole: Vec3Tuple;
  /** Blend weight 0..1 */
  weight: number;
  /** Extra shoulder/clavicle elevation & protraction in degrees [elevZ, protrY] */
  clavicle?: [number, number];
  /** Wrist orientation override in degrees [flexX, pronateY, deviateZ] */
  wristDeg?: Vec3Tuple;
  /** Optional world-space sword blade aim vector (hilt -> tip) for true swordsmanship orientation */
  bladeDir?: Vec3Tuple;
  /** Optional world-space razor cutting edge (ha) direction hint */
  bladeEdge?: Vec3Tuple;
}

export interface FootIKTarget {
  /** Foot ankle/sole world position [x, y, z] in Three.js meters (y = 0.07 is floor ankle height) */
  target: Vec3Tuple;
  /** World-space knee pole direction hint */
  pole: Vec3Tuple;
  /** Whether foot is planted flat on floor (0.000 cm slide lock) */
  planted: boolean;
  /** Foot yaw in degrees around Y (0 = pointing +Z) */
  yawDeg?: number;
  /** Extra foot pitch in degrees (positive = toes pointed down/kick extension) */
  pitchDeg?: number;
}

export interface CombatKeyframe {
  /** Normalized progress or exact frame number (at 60fps base) */
  frame: number;
  /** Easing curve INTO this keyframe from the previous keyframe */
  ease?: CombatEasing;
  /** Hips world position [x, y, z] (stance origin ~ [0, 0.87, 0]) */
  hipsPos: Vec3Tuple;
  /** Torso / spine / head rotations in degrees [rx, ry, rz] (Three.js XYZ) */
  hipsRot: Vec3Tuple;
  spineRot: Vec3Tuple;
  spine1Rot: Vec3Tuple;
  spine2Rot: Vec3Tuple;
  neckRot?: Vec3Tuple;
  headRot?: Vec3Tuple;
  /** Analytical 2-Bone Arm IK targets (Left & Right) */
  leftArmIK: ArmIKTarget;
  rightArmIK: ArmIKTarget;
  /** Analytical 2-Bone Leg IK targets (Left & Right) */
  leftFootIK: FootIKTarget;
  rightFootIK: FootIKTarget;
  /** Hand pose presets */
  leftHandPose?: CombatHandPose;
  rightHandPose?: CombatHandPose;
  /** When true, locks the off-hand physically onto the lower Zanpakuto tsuka hilt (two-handed Kendo grip!) */
  twoHandSword?: boolean;
}

export interface CombatClipSpec {
  id: string;
  /** Exact Unity/Blender filename stem, e.g. Budokai_ZClassic_01_SnapJab */
  clipName: string;
  title: string;
  shortTitle: string;
  category: Exclude<CombatCategoryId, 'all'>;
  categoryLabel: string;
  /** CombatAnimationSet role for Unity C# integration snippet */
  unityRole: 'rush' | 'smash' | 'finisher' | 'launcher' | 'dashAttack' | 'airSmash' | 'utility';
  /** Style group for rush/smash/finisher arrays */
  styleGroup: string;
  /** Weapon discipline ('katana' enables blade-aiming IK; 'reishiBow' enables Quincy Spirit Bow; 'dualPistols' enables Dual Gunslinger pistols) */
  weaponMode?: 'unarmed' | 'katana' | 'reishiBow' | 'dualPistols';
  /** Total frame count at 60 FPS (frames 0..frames inclusive -> frames + 1 baked samples) */
  frames: number;
  /** Primary contact frame(s) at 60 FPS */
  contacts: number[];
  /** Cancel window frame at 60 FPS (next link in chain starts from THIS pose!) */
  cancel: number;
  /** Recovery frame at 60 FPS */
  recover: number;
  /** Striking limb(s), 1-to-1 with contacts */
  limbs: LimbCode[];
  /** True only for loopable Idle / Guard clips */
  isLoop: boolean;
  /** Short technical note exported in timing JSON sidecar */
  notes: string;
  /** Optional chain predecessor: Frame 0 of this clip snaps to prevClip at prevClip.cancel */
  chainFrom?: {
    clipId: string;
    atFrame?: number; // defaults to predecessor's cancel frame
  };
  /** Base keyframes at 60 FPS (Frame 0 is auto-injected from STANCE or chainFrom) */
  keyframes: CombatKeyframe[];
  /** Optional airborne jump arc [takeoffFrame, landFrame, apexAddM] */
  jumpArc?: {
    takeoffFrame: number;
    landFrame: number;
    apexHeightM: number;
  };
  /** Optional 3D stage movement, behind-the-back Shunpo teleports & sky-launch dummy choreography */
  stageChoreography?: CombatStageChoreography;
  /** Optional ranged Quincy Reishi spirit arrow or Dual Pistol tracer projectile spawns tied to contact indices */
  rangedVolley?: CombatArrowVolleyEvent[];
  /** When true, Hips pitch/roll solve 1:1 without grounded hunch attenuation (for 180°/360° flips, upside-down jumps & cartwheels) */
  fullAcrobaticHips?: boolean;
}

export type CombatRangedVolleyStyle =
  | 'single'
  | 'tripleFan'
  | 'rapidStream'
  | 'lichtRegen'
  | 'heiligCannon'
  | 'pistolShot'
  | 'dualCrossShot'
  | 'gunKataBarrage'
  | 'twinCannon';

export interface CombatArrowVolleyEvent {
  /** 0-based index into clip.contacts when the projectile(s) fire */
  contactIndex: number;
  /** Visual & audio volley archetype */
  style: CombatRangedVolleyStyle;
  /** Optional firing hand for Dual Pistols ('L' = Left Silver Wolf, 'R' = Right Ebony Fang, 'both' = Twin) */
  hand?: 'L' | 'R' | 'both';
  /** Number of glowing projectiles spawned (default inferred from style) */
  arrowCount?: number;
  /** Flight trajectory mode */
  arcMode?: 'direct' | 'skyRain' | 'piercingBeam';
  /** Optional energy glow tint hex */
  colorHex?: string;
}

export interface CombatStageChoreography {
  /** Initial world-space fighter offset [x, y, z] relative to dojo origin (0,0,0 = in front of dummy; 0,0,2.36 = behind dummy!) */
  fighterPos?: [number, number, number];
  /** Initial world-space fighter yaw around Y in degrees (0 = facing +Z front; 180 = facing -Z behind dummy!) */
  fighterYawDeg?: number;
  /** Optional mid-clip Shunpo teleport or dash movement */
  teleportAtFrame?: number;
  teleportToPos?: [number, number, number];
  teleportToYawDeg?: number;
  /** If > 0, glides smoothly over this many frames (flash dash); if 0/omitted, instant Shunpo vanish flash! */
  dashFrames?: number;
  /** Optional second teleport (e.g., sky-to-ground return for finisher aura pose) */
  secondTeleportAtFrame?: number;
  secondTeleportToPos?: [number, number, number];
  secondTeleportToYawDeg?: number;
  /** Dummy launch / air-juggle / meteor-spike reactions triggered at specific contact indices (0-based) */
  dummyActions?: Array<{
    contactIndex: number;
    action: 'launchSky' | 'airJuggle' | 'spikeDown';
    targetY?: number;
  }>;
}

export interface CombatSolvedFrame {
  frame: number;
  /** Hips world position in Three.js meters */
  hipsPos: Vec3Tuple;
  /** All 22 body bone local XYZ Euler rotations in radians (legacy telemetry / inspection) */
  rotations: Record<BoneName, Vec3Tuple>;
  /** All 22 body bone local unit quaternions [qx, qy, qz, qw] (gimbal-free, sign-continuity enforced!) */
  localQuats: Record<BoneName, [number, number, number, number]>;
  /** All 52 Mixamo bone local T-Pose quaternions [qx, qy, qz, qw] in Three.js basis (continuity-enforced!) */
  tPoseQuatsThree: Record<string, [number, number, number, number]>;
  /** Active hand poses */
  leftHandPose: CombatHandPose;
  rightHandPose: CombatHandPose;
  /** World positions of key strike points at this frame (Three.js meters) */
  strikeWorldPos: Record<LimbCode, Vec3Tuple>;
  /** Foot world heights (min sole Y in meters) */
  leftFootMinY: number;
  rightFootMinY: number;
  leftFootXZ: [number, number];
  rightFootXZ: [number, number];
  leftPlanted: boolean;
  rightPlanted: boolean;
}

export interface CombatSolvedTrack {
  clip: CombatClipSpec;
  frames: CombatSolvedFrame[];
  /** Adjusted timing frames reflecting current impactHoldFrames tuning */
  effectiveContacts: number[];
  effectiveCancel: number;
  effectiveRecover: number;
  effectiveTotalFrames: number;
  /** Measured forward reach (+Z) of primary striking limb at primary contact frame (meters) */
  contactReachM: number;
  /** Measured contact speed of primary striking limb at contact frame (m/s) */
  contactVelocityMps: number;
}

export interface CombatAuditResult {
  clipId: string;
  clipName: string;
  passed: boolean;
  maxPlantedFootSlideCm: number;
  lowestFootHeightCm: number;
  contactReachM: number;
  reachPass: boolean;
  chainContinuityErrorCm: number;
  chainPass: boolean;
  stanceReturnErrorCm: number;
  stancePass: boolean;
  quaternionSignFlips: number;
  fingerCurlActive: boolean;
  notes: string[];
}

export interface UnityWarpEventJSON {
  /** Frame index (60 FPS) when this position/teleport triggers */
  frame: number;
  /** Semantic position relative to the enemy target */
  side: 'front' | 'behind' | 'leftFlank' | 'rightFlank';
  /** Target-relative offset in Unity Left-Handed meters (target at origin, initial attack dir = +Z) */
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  /** Fighter Y-axis facing yaw in Unity degrees (0 = +Z toward target, 180 = -Z behind target) */
  yawDeg: number;
  /** If > 0, smoothly dash from previous offset over this many frames instead of instant blink */
  dashFrames: number;
  /** True when warping above ground (Y > 0.5m) */
  isSkyWarp: boolean;
}

export interface UnityTargetActionJSON {
  contactIndex: number;
  frame: number;
  action: 'launchSky' | 'airJuggle' | 'spikeDown';
  targetHeightM: number;
}

export interface UnityStageChoreographyJSON {
  /** Nominal strike engagement distance in meters (default 1.18m) */
  engagementDistanceM: number;
  /** Ordered target-relative start pose + mid-clip Shunpo / Instant Transmission warps */
  warps: UnityWarpEventJSON[];
  /** Enemy knockup, mid-air juggle, and floor-spike triggers tied to contact frames */
  targetActions: UnityTargetActionJSON[];
}

export type ComboContinuityMode = 'adaptive' | 'strictAerial' | 'legacy';

export interface TimingSidecarJSON {
  name: string;
  frames: number;
  fps: 60;
  contacts: number[];
  cancel: number;
  recover: number;
  notes: string;
  limbs: LimbCode[];
  weaponMode?: 'unarmed' | 'katana' | 'reishiBow' | 'dualPistols';
  styleGroup?: string;
  unityRole?: string;
  continuityMode?: ComboContinuityMode;
  adaptiveOverride?: boolean;
  choreography?: UnityStageChoreographyJSON;
  rangedVolley?: Array<{
    contactIndex: number;
    frame: number;
    style: CombatRangedVolleyStyle;
    hand?: 'L' | 'R' | 'both';
    arrowCount: number;
    arcMode: 'direct' | 'skyRain' | 'piercingBeam';
    colorHex?: string;
  }>;
}

export interface CombatChainPreset {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  clipIds: string[];
  featured?: boolean;
  styleType?: 'sword' | 'h2h' | 'bow' | 'pistols';
  accent?: 'cyan' | 'amber' | 'crimson' | 'violet' | 'emerald';
  hitCount?: number;
  tagline?: string;
}

