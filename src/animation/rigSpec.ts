export type BoneName =
  | 'Hips'
  | 'Spine'
  | 'Spine1'
  | 'Spine2'
  | 'Neck'
  | 'Head'
  | 'LeftShoulder'
  | 'LeftArm'
  | 'LeftForeArm'
  | 'LeftHand'
  | 'RightShoulder'
  | 'RightArm'
  | 'RightForeArm'
  | 'RightHand'
  | 'LeftUpLeg'
  | 'LeftLeg'
  | 'LeftFoot'
  | 'LeftToeBase'
  | 'RightUpLeg'
  | 'RightLeg'
  | 'RightFoot'
  | 'RightToeBase';

export interface BoneDef {
  name: BoneName;
  parent: BoneName | null;
  /** Local offset from parent in meters (Three.js Y-up, facing +Z) */
  offset: [number, number, number];
  /** Visual bone tip offset for Blender EditBone tail / BVH End Site */
  tipOffset?: [number, number, number];
}

/**
 * 22-bone Mixamo / Blender-compatible humanoid skeleton proportioned for a
 * 2.01m (6'7") athletic NBA wing defender with 2.13m wingspan.
 * Standing rest Hips height = 1.04m so feet/sneaker soles sit flush at y = 0.0m.
 */
export const BONE_DEFS: BoneDef[] = [
  { name: 'Hips', parent: null, offset: [0, 1.04, 0] },
  { name: 'Spine', parent: 'Hips', offset: [0, 0.13, 0] },
  { name: 'Spine1', parent: 'Spine', offset: [0, 0.16, 0] },
  { name: 'Spine2', parent: 'Spine1', offset: [0, 0.17, 0] },
  { name: 'Neck', parent: 'Spine2', offset: [0, 0.16, 0.01] },
  { name: 'Head', parent: 'Neck', offset: [0, 0.11, 0.01], tipOffset: [0, 0.22, 0] },

  { name: 'LeftShoulder', parent: 'Spine2', offset: [0.08, 0.13, 0] },
  { name: 'LeftArm', parent: 'LeftShoulder', offset: [0.15, -0.02, 0] },
  { name: 'LeftForeArm', parent: 'LeftArm', offset: [0, -0.32, 0] },
  { name: 'LeftHand', parent: 'LeftForeArm', offset: [0, -0.29, 0], tipOffset: [0, -0.20, 0] },

  { name: 'RightShoulder', parent: 'Spine2', offset: [-0.08, 0.13, 0] },
  { name: 'RightArm', parent: 'RightShoulder', offset: [-0.15, -0.02, 0] },
  { name: 'RightForeArm', parent: 'RightArm', offset: [0, -0.32, 0] },
  { name: 'RightHand', parent: 'RightForeArm', offset: [0, -0.29, 0], tipOffset: [0, -0.20, 0] },

  { name: 'LeftUpLeg', parent: 'Hips', offset: [0.115, -0.04, 0] },
  { name: 'LeftLeg', parent: 'LeftUpLeg', offset: [0, -0.47, 0] },
  { name: 'LeftFoot', parent: 'LeftLeg', offset: [0, -0.45, 0] },
  { name: 'LeftToeBase', parent: 'LeftFoot', offset: [0, -0.08, 0.15], tipOffset: [0, 0, 0.11] },

  { name: 'RightUpLeg', parent: 'Hips', offset: [-0.115, -0.04, 0] },
  { name: 'RightLeg', parent: 'RightUpLeg', offset: [0, -0.47, 0] },
  { name: 'RightFoot', parent: 'RightLeg', offset: [0, -0.45, 0] },
  { name: 'RightToeBase', parent: 'RightFoot', offset: [0, -0.08, 0.15], tipOffset: [0, 0, 0.11] },
];

export const BONE_MAP: Record<BoneName, BoneDef> = BONE_DEFS.reduce(
  (acc, def) => {
    acc[def.name] = def;
    return acc;
  },
  {} as Record<BoneName, BoneDef>,
);

export type Vec3Tuple = [number, number, number];

/** Degrees [rx, ry, rz] in local XYZ Euler order per bone */
export type BoneRotationsDeg = Partial<Record<BoneName, Vec3Tuple>>;

export interface KeyframePose {
  /** Normalized time 0.0 -> 1.0 */
  t: number;
  /** Offset from rest Hips position [dx, dy, dz] in meters */
  rootDelta: Vec3Tuple;
  /** Local bone rotations in degrees [rx, ry, rz] */
  bones: BoneRotationsDeg;
  /** Optional synchronized reference basketball world position [x, y, z] */
  ballPos: Vec3Tuple;
  /** Optional ball spin rate multiplier */
  ballSpin?: number;
}

export interface AnimationPhase {
  id: 'load' | 'explode' | 'contact' | 'recovery';
  label: string;
  start: number; // 0..1
  end: number;   // 0..1
}

export type ClipCategory = 'jumpshot' | 'dribble' | 'dunk' | 'layup' | 'block' | 'steal';

export interface DribbleSegment {
  /** Normalized segment start time 0..1 */
  start: number;
  /** Normalized segment end time 0..1 */
  end: number;
  /** 'hand' locks ball to FK palm; 'bounce' drives crisp fingertip-to-floor-to-palm physics */
  mode: 'hand' | 'bounce';
  /** Active hand when mode === 'hand' */
  hand?: 'Left' | 'Right';
  /** Release hand when mode === 'bounce' */
  fromHand?: 'Left' | 'Right';
  /** Catch hand when mode === 'bounce' */
  toHand?: 'Left' | 'Right';
  /** Exact normalized floor impact time inside [start, end] when mode === 'bounce' */
  bounceT?: number;
  /** Floor bounce offset [dx, dz] relative to Hips XZ (unmirrored; auto-mirrored) */
  bounceOffsetXZ?: [number, number];
  /** Optional world-space palm offset when mode === 'hand' */
  palmOffset?: Vec3Tuple;
}

export interface FootworkBeat {
  id:
    | 'dribble'
    | 'gather'
    | 'step1'
    | 'step2'
    | 'liftoff'
    | 'release'
    | 'slam'
    | 'land'
    | 'move'
    | 'bounce'
    | 'burst';
  /** Short HUD & timeline label (e.g. "Step 0 · Gather (L)" or "Low Crossover Bounce") */
  label: string;
  /** Compact scrubber tick tag (e.g. "DRIB", "HESI", "CROSS", "BURST") */
  shortTag: string;
  /** Blender Pose Marker name (e.g. "STEP_1_PLANT_R" or "CROSSOVER_BOUNCE") */
  markerName: string;
  /** Exact normalized time 0..1 */
  t: number;
  /** Foot contacting hardwood on this beat (if any) */
  foot?: 'Left' | 'Right' | 'Both';
  /** Legal NBA step count after gather (0 = Gather/Zero step, 1 = Step 1, 2 = Step 2) */
  stepNumber?: 0 | 1 | 2;
}

export interface AnimationClipSpec {
  id: string;
  blenderName: string;
  title: string;
  shortTitle: string;
  category: ClipCategory;
  durationSec: number;
  summary: string;
  gameTag: string;
  activeHand: 'RightHand' | 'LeftHand';
  peakTime: number;
  contactWindow: [number, number];
  verticalApexCm: number;
  phases: AnimationPhase[];
  /** NBA-legal gather & step cadence or dribble beat cues */
  footwork?: FootworkBeat[];
  /** Human-readable NBA rule / move summary */
  legalStepSummary?: string;
  /** Exact hand-to-floor-to-hand dribble bounce & palm-pocket physics segments */
  dribbleTrack?: DribbleSegment[];
  keyframes: KeyframePose[];
}

export interface TuningOptions {
  rootMotion: boolean;
  mirror: boolean;
  explosiveness: number; // 0.75 .. 1.25
  exportFps: 30 | 60;
}

export interface EvaluatedPose {
  rootPos: Vec3Tuple;
  /** Local Euler rotations in radians [rx, ry, rz] */
  rotations: Record<BoneName, Vec3Tuple>;
  ballPos: Vec3Tuple;
  ballSpin: number;
  inContactWindow: boolean;
  activePhase: AnimationPhase;
  activeFootwork: FootworkBeat | null;
}

export type CameraPresetId = 'broadcast' | 'rimSide' | 'baseline' | 'topDown' | 'front';

export interface ViewportOptions {
  showBones: boolean;
  xrayBones: boolean;
  showTrail: boolean;
  showHitbox: boolean;
  showContext: boolean;
}
