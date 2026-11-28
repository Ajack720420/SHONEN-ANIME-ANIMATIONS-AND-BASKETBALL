import { Vec3Tuple } from '../animation/rigSpec';
import {
  CombatClipSpec,
  CombatHandPose,
  CombatKeyframe,
  CombatSolvedFrame,
  CombatSolvedTrack,
  CombatTuningOptions,
} from './combatRigSpec';
import { COMBAT_STANCE, cloneCombatKeyframe, solveCombatClipTrack } from './combatSolver';

export type CombatPoseCategoryId =
  | 'all'
  | 'aura'
  | 'h2h'
  | 'sword'
  | 'bow'
  | 'pistols'
  | 'custom';

export interface CombatPoseCategoryDef {
  id: CombatPoseCategoryId;
  label: string;
  shortLabel: string;
}

export const COMBAT_POSE_CATEGORIES: CombatPoseCategoryDef[] = [
  { id: 'all', label: 'All Poses', shortLabel: 'All Poses' },
  { id: 'aura', label: 'Aura & Stances', shortLabel: 'Aura & Stances' },
  { id: 'h2h', label: 'Hand-to-Hand', shortLabel: 'Hand-to-Hand' },
  { id: 'sword', label: 'Sword & Katana', shortLabel: 'Sword' },
  { id: 'bow', label: 'Quincy Archer', shortLabel: 'Archer' },
  { id: 'pistols', label: 'Dual Pistols', shortLabel: 'Dual Guns' },
  { id: 'custom', label: 'My Captures', shortLabel: 'My Captures' },
];

export interface CombatPoseSpec {
  id: string;
  name: string;
  shortName: string;
  category: Exclude<CombatPoseCategoryId, 'all'>;
  categoryLabel: string;
  weaponMode: 'unarmed' | 'katana' | 'reishiBow' | 'dualPistols';
  tagline: string;
  /** References an existing clip + exact hero frame to freeze */
  sourceClipId?: string;
  sourceFrame?: number;
  /** Or a standalone hand-crafted CombatClipSpec for bespoke stances & aura poses */
  customClip?: CombatClipSpec;
  /** Optional world-space stage offset so ranged / aerial / upside-down poses frame cleanly */
  stagePos?: [number, number, number];
  stageYawDeg?: number;
}

export interface SavedCustomPose {
  id: string;
  name: string;
  sourceClipId: string;
  sourceFrame: number;
  weaponMode: 'unarmed' | 'katana' | 'reishiBow' | 'dualPistols';
  tagline: string;
}

interface StaticPosePatch {
  hipsPos?: Vec3Tuple;
  hipsRot?: Vec3Tuple;
  spineRot?: Vec3Tuple;
  spine1Rot?: Vec3Tuple;
  spine2Rot?: Vec3Tuple;
  neckRot?: Vec3Tuple;
  headRot?: Vec3Tuple;
  lArm?: Vec3Tuple;
  lPole?: Vec3Tuple;
  lWrist?: Vec3Tuple;
  rArm?: Vec3Tuple;
  rPole?: Vec3Tuple;
  rWrist?: Vec3Tuple;
  rBlade?: Vec3Tuple;
  rEdge?: Vec3Tuple;
  lFoot?: Vec3Tuple;
  lPlanted?: boolean;
  rFoot?: Vec3Tuple;
  rPlanted?: boolean;
  lHand?: CombatHandPose;
  rHand?: CombatHandPose;
  twoHandSword?: boolean;
}

function makeStaticPoseKey(frame: number, p: StaticPosePatch, breathY = 0): CombatKeyframe {
  const k = cloneCombatKeyframe(COMBAT_STANCE, frame);
  k.ease = 'io2';
  if (p.hipsPos) k.hipsPos = [p.hipsPos[0], p.hipsPos[1] + breathY, p.hipsPos[2]];
  else k.hipsPos = [k.hipsPos[0], k.hipsPos[1] + breathY, k.hipsPos[2]];
  if (p.hipsRot) k.hipsRot = p.hipsRot;
  if (p.spineRot) k.spineRot = p.spineRot;
  if (p.spine1Rot) k.spine1Rot = p.spine1Rot;
  if (p.spine2Rot) k.spine2Rot = p.spine2Rot;
  if (p.neckRot) k.neckRot = p.neckRot;
  if (p.headRot) k.headRot = p.headRot;
  if (p.lArm) k.leftArmIK.target = [p.lArm[0], p.lArm[1] + breathY * 0.8, p.lArm[2]];
  if (p.lPole) k.leftArmIK.pole = p.lPole;
  if (p.lWrist) k.leftArmIK.wristDeg = p.lWrist;
  if (p.rArm) k.rightArmIK.target = [p.rArm[0], p.rArm[1] + breathY * 0.8, p.rArm[2]];
  if (p.rPole) k.rightArmIK.pole = p.rPole;
  if (p.rWrist) k.rightArmIK.wristDeg = p.rWrist;
  if (p.rBlade) k.rightArmIK.bladeDir = p.rBlade;
  if (p.rEdge) k.rightArmIK.bladeEdge = p.rEdge;
  if (p.lFoot) k.leftFootIK.target = p.lFoot;
  if (p.lPlanted !== undefined) k.leftFootIK.planted = p.lPlanted;
  if (p.rFoot) k.rightFootIK.target = p.rFoot;
  if (p.rPlanted !== undefined) k.rightFootIK.planted = p.rPlanted;
  if (p.lHand) k.leftHandPose = p.lHand;
  if (p.rHand) k.rightHandPose = p.rHand;
  if (p.twoHandSword !== undefined) k.twoHandSword = p.twoHandSword;
  return k;
}

function makeCustomPoseClip(
  id: string,
  clipName: string,
  title: string,
  weaponMode: 'unarmed' | 'katana' | 'reishiBow' | 'dualPistols',
  notes: string,
  patch: StaticPosePatch,
  stagePos?: [number, number, number],
  stageYawDeg?: number,
): CombatClipSpec {
  return {
    id,
    clipName,
    title,
    shortTitle: title,
    category:
      weaponMode === 'dualPistols'
        ? 'gunslinger'
        : weaponMode === 'reishiBow'
          ? 'quincy'
          : weaponMode === 'katana'
            ? 'soulreaper'
            : 'special',
    categoryLabel: 'Pose Library',
    unityRole: 'utility',
    styleGroup: 'PoseLibrary',
    weaponMode,
    frames: 60,
    contacts: [],
    cancel: 0,
    recover: 0,
    limbs: ['RH'],
    isLoop: true,
    notes,
    stageChoreography: stagePos
      ? { fighterPos: stagePos, fighterYawDeg: stageYawDeg ?? 0 }
      : undefined,
    keyframes: [
      makeStaticPoseKey(0, patch, 0),
      makeStaticPoseKey(30, patch, 0.012),
      makeStaticPoseKey(60, patch, 0),
    ],
  };
}

export const COMBAT_POSE_LIBRARY: CombatPoseSpec[] = [
  // =========================================================================
  // 1. AURA & HERO STANCES (Bespoke Hand-Crafted Shonen Poses)
  // =========================================================================
  {
    id: 'pose_aura_crossed',
    name: 'Cold Arms-Crossed Villain Aura',
    shortName: 'Arms-Crossed Aura',
    category: 'aura',
    categoryLabel: 'Aura & Stances',
    weaponMode: 'unarmed',
    tagline: 'Tall, unfazed Shonen boss posture with arms folded tight across chest and cold chin tilt.',
    customClip: makeCustomPoseClip(
      'pose_aura_crossed',
      'Pose_Aura_01_ColdArmsCrossed',
      'Cold Arms-Crossed Villain Aura',
      'unarmed',
      'Static/breathing Shonen aura stance with arms folded across chest.',
      {
        hipsPos: [0, 0.96, 0],
        hipsRot: [-2, -16, 0],
        spineRot: [-2, 4, 0],
        spine2Rot: [-2, 8, 0],
        headRot: [6, 10, -4],
        lArm: [-0.14, 1.24, 0.24],
        lPole: [0.42, 1.16, 0.04],
        rArm: [0.14, 1.26, 0.26],
        rPole: [-0.42, 1.16, 0.04],
        lFoot: [0.16, 0.07, 0.10],
        lPlanted: true,
        rFoot: [-0.18, 0.07, -0.10],
        rPlanted: true,
        lHand: 'openPalm',
        rHand: 'openPalm',
      },
    ),
  },
  {
    id: 'pose_aura_powerup',
    name: 'Shonen Ki Power-Up Roar',
    shortName: 'Ki Power-Up',
    category: 'aura',
    categoryLabel: 'Aura & Stances',
    weaponMode: 'unarmed',
    tagline: 'Wide planted stance, fists clenched tightly at ribs, elbows flared back channeling explosive aura!',
    customClip: makeCustomPoseClip(
      'pose_aura_powerup',
      'Pose_Aura_02_KiPowerUpRoar',
      'Shonen Ki Power-Up Roar',
      'unarmed',
      'Wide grounded ki-charge power-up pose.',
      {
        hipsPos: [0, 0.80, -0.02],
        hipsRot: [10, 0, 0],
        spineRot: [-4, 0, 0],
        spine2Rot: [-10, 0, 0],
        headRot: [-14, 0, 0],
        lArm: [0.34, 1.02, 0.14],
        lPole: [0.58, 1.06, -0.22],
        rArm: [-0.34, 1.02, 0.14],
        rPole: [-0.58, 1.06, -0.22],
        lFoot: [0.32, 0.07, 0.12],
        lPlanted: true,
        rFoot: [-0.32, 0.07, -0.06],
        rPlanted: true,
        lHand: 'tightFist',
        rHand: 'tightFist',
      },
    ),
  },
  {
    id: 'pose_aura_dashcrouch',
    name: 'Predator Shunpo Launch Crouch',
    shortName: 'Shunpo Crouch',
    category: 'aura',
    categoryLabel: 'Aura & Stances',
    weaponMode: 'unarmed',
    tagline: 'Deep coiled ninja dash crouch coiled to vanish in a single explosive frame.',
    customClip: makeCustomPoseClip(
      'pose_aura_dashcrouch',
      'Pose_Aura_03_PredatorDashCrouch',
      'Predator Shunpo Launch Crouch',
      'unarmed',
      'Low coiled ninja launch crouch ready for flash-step dash.',
      {
        hipsPos: [0, 0.56, 0.08],
        hipsRot: [28, -14, 0],
        spineRot: [16, 6, 0],
        spine2Rot: [14, 10, 0],
        headRot: [-28, 8, 0],
        lArm: [0.32, 0.52, 0.44],
        lPole: [0.52, 0.82, 0.14],
        rArm: [-0.36, 0.72, -0.22],
        rPole: [-0.54, 0.96, -0.34],
        lFoot: [0.22, 0.07, 0.36],
        lPlanted: true,
        rFoot: [-0.22, 0.07, -0.34],
        rPlanted: true,
        lHand: 'openPalm',
        rHand: 'tightFist',
      },
    ),
  },
  {
    id: 'pose_aura_boss',
    name: 'Unfazed Master Hands-Low',
    shortName: 'Unfazed Master',
    category: 'aura',
    categoryLabel: 'Aura & Stances',
    weaponMode: 'unarmed',
    tagline: 'Calm upright anime master stance with relaxed hands and ice-cold side-eye stare.',
    customClip: makeCustomPoseClip(
      'pose_aura_boss',
      'Pose_Aura_04_UnfazedMaster',
      'Unfazed Master Hands-Low',
      'unarmed',
      'Relaxed upright master stance with subtle breathing.',
      {
        hipsPos: [0, 0.97, 0],
        hipsRot: [0, -28, 0],
        spineRot: [0, 6, 0],
        spine2Rot: [0, 8, 0],
        headRot: [4, 22, -3],
        lArm: [0.26, 0.88, 0.14],
        lPole: [0.38, 1.12, -0.02],
        rArm: [-0.26, 0.86, -0.04],
        rPole: [-0.38, 1.12, -0.14],
        lFoot: [0.16, 0.07, 0.18],
        lPlanted: true,
        rFoot: [-0.18, 0.07, -0.18],
        rPlanted: true,
        lHand: 'guardReady',
        rHand: 'guardReady',
      },
    ),
  },
  {
    id: 'pose_aura_guard',
    name: 'Orthodox Shonen Fighting Stance',
    shortName: 'Fighting Guard',
    category: 'aura',
    categoryLabel: 'Aura & Stances',
    weaponMode: 'unarmed',
    tagline: 'Balanced martial-arts guard protecting chin and ribs with crisp tournament-ready posture.',
    customClip: makeCustomPoseClip(
      'pose_aura_guard',
      'Pose_Aura_05_FightingGuard',
      'Orthodox Shonen Fighting Stance',
      'unarmed',
      'Canonical balanced martial-arts combat stance.',
      {},
    ),
  },
  {
    id: 'pose_aura_victory',
    name: 'Sky-Point Champion Victory',
    shortName: 'Sky-Point Victory',
    category: 'aura',
    categoryLabel: 'Aura & Stances',
    weaponMode: 'unarmed',
    tagline: 'Iconic tournament champion pose pointing skyward with left fist planted on hip.',
    customClip: makeCustomPoseClip(
      'pose_aura_victory',
      'Pose_Aura_06_SkyPointVictory',
      'Sky-Point Champion Victory',
      'unarmed',
      'Heroic sky-pointing tournament victory stance.',
      {
        hipsPos: [0, 0.96, 0],
        hipsRot: [-4, -18, 4],
        spineRot: [-2, 4, -2],
        spine2Rot: [-4, 6, -2],
        headRot: [-8, 10, -4],
        lArm: [0.28, 1.00, 0.08],
        lPole: [0.48, 1.10, -0.08],
        rArm: [-0.18, 1.94, 0.12],
        rPole: [-0.34, 1.56, 0.02],
        lFoot: [0.18, 0.07, 0.16],
        lPlanted: true,
        rFoot: [-0.18, 0.07, -0.14],
        rPlanted: true,
        lHand: 'tightFist',
        rHand: 'openPalm',
      },
    ),
  },

  // =========================================================================
  // 2. HAND-TO-HAND ACTION FREEZE-FRAMES
  // =========================================================================
  {
    id: 'pose_h2h_reversekick',
    name: '180° Reverse Face Kick Freeze',
    shortName: '180° Reverse Kick',
    category: 'h2h',
    categoryLabel: 'Hand-to-Hand',
    weaponMode: 'unarmed',
    tagline: 'Rock Lee-style spinning high reverse kick frozen at exact apex head-height extension.',
    sourceClipId: 'lotus_h2h_01',
    sourceFrame: 15,
  },
  {
    id: 'pose_h2h_lowsweep',
    name: 'Low Whirlwind Leg Sweep',
    shortName: 'Low Leg Sweep',
    category: 'h2h',
    categoryLabel: 'Hand-to-Hand',
    weaponMode: 'unarmed',
    tagline: 'Razor-low breakdance sweep skimming the dojo floor to take out an opponent’s base.',
    sourceClipId: 'lotus_h2h_02',
    sourceFrame: 17,
  },
  {
    id: 'pose_h2h_uppercut',
    name: 'Dragon Sky-Launcher Uppercut',
    shortName: 'Sky Uppercut',
    category: 'h2h',
    categoryLabel: 'Hand-to-Hand',
    weaponMode: 'unarmed',
    tagline: 'Explosive rising uppercut launching enemies skyward into an Instant Transmission juggle.',
    sourceClipId: 'warp_h2h_02',
    sourceFrame: 19,
  },
  {
    id: 'pose_h2h_meteor',
    name: 'Sky Meteor Hammer Spike',
    shortName: 'Meteor Spike',
    category: 'h2h',
    categoryLabel: 'Hand-to-Hand',
    weaponMode: 'unarmed',
    tagline: 'Mid-air two-fisted meteor slam crashing straight down from high altitude.',
    sourceClipId: 'warp_h2h_05',
    sourceFrame: 18,
    stagePos: [0, 1.45, 0],
  },
  {
    id: 'pose_h2h_palmburst',
    name: 'Thunder God Ki-Palm Finisher',
    shortName: 'Ki-Palm Burst',
    category: 'h2h',
    categoryLabel: 'Hand-to-Hand',
    weaponMode: 'unarmed',
    tagline: 'Full-extension Shonen shockwave palm thrust at peak kinetic snap.',
    sourceClipId: 'thunder_h2h_05',
    sourceFrame: 22,
  },

  // =========================================================================
  // 3. SWORD & KATANA STANCES & ACTION FREEZE-FRAMES
  // =========================================================================
  {
    id: 'pose_swd_iaido',
    name: 'Iaido Flash-Draw Stance',
    shortName: 'Iaido Draw',
    category: 'sword',
    categoryLabel: 'Sword & Katana',
    weaponMode: 'katana',
    tagline: 'Coiled low samurai Iaido crouch with katana gripped at hip ready for a zero-frame flash cut.',
    customClip: makeCustomPoseClip(
      'pose_swd_iaido',
      'Pose_Sword_01_IaidoFlashDraw',
      'Iaido Flash-Draw Stance',
      'katana',
      'Coiled low Iaido quick-draw samurai stance.',
      {
        hipsPos: [0, 0.72, 0.04],
        hipsRot: [14, -36, 0],
        spineRot: [8, 12, 0],
        spine2Rot: [8, 16, 0],
        headRot: [-14, 18, 0],
        lArm: [0.28, 0.86, 0.24],
        lPole: [0.46, 0.94, -0.02],
        rArm: [0.16, 0.88, 0.30],
        rPole: [-0.28, 0.92, -0.08],
        rBlade: [-0.25, -0.18, -0.95],
        rEdge: [0, -1, 0],
        lFoot: [0.22, 0.07, 0.30],
        lPlanted: true,
        rFoot: [-0.24, 0.07, -0.28],
        rPlanted: true,
        lHand: 'tightFist',
        rHand: 'tightFist',
      },
    ),
  },
  {
    id: 'pose_swd_jodan',
    name: 'Jodan High Overhead Guard',
    shortName: 'Jodan High Guard',
    category: 'sword',
    categoryLabel: 'Sword & Katana',
    weaponMode: 'katana',
    tagline: 'Commanding two-handed high samurai stance raising the katana overhead before a cleaving strike.',
    customClip: makeCustomPoseClip(
      'pose_swd_jodan',
      'Pose_Sword_02_JodanOverheadGuard',
      'Jodan High Overhead Guard',
      'katana',
      'Regal two-handed Jodan high samurai guard.',
      {
        hipsPos: [0, 0.90, 0],
        hipsRot: [4, -18, 0],
        spineRot: [-2, 4, 0],
        spine2Rot: [-4, 6, 0],
        headRot: [4, 10, 0],
        lArm: [0.02, 1.66, 0.24],
        lPole: [0.36, 1.48, 0.16],
        rArm: [-0.04, 1.72, 0.26],
        rPole: [-0.36, 1.50, 0.16],
        rBlade: [0.0, 0.72, -0.69],
        rEdge: [0, 0.69, 0.72],
        lFoot: [0.18, 0.07, 0.28],
        lPlanted: true,
        rFoot: [-0.20, 0.07, -0.26],
        rPlanted: true,
        lHand: 'tightFist',
        rHand: 'tightFist',
        twoHandSword: true,
      },
    ),
  },
  {
    id: 'pose_swd_cyclone',
    name: '360° Spinning Cyclone Slash',
    shortName: '360° Blade Spin',
    category: 'sword',
    categoryLabel: 'Sword & Katana',
    weaponMode: 'katana',
    tagline: 'Full-momentum horizontal tornado blade extension frozen mid-spin.',
    sourceClipId: 'cyclone_swd_02',
    sourceFrame: 18,
  },
  {
    id: 'pose_swd_zangetsu',
    name: 'Zangetsu Final Cleave Impact',
    shortName: 'Final Cleave',
    category: 'sword',
    categoryLabel: 'Sword & Katana',
    weaponMode: 'katana',
    tagline: 'Devastating diagonal finishing slash frozen at exact blade-contact impact.',
    sourceClipId: 'aura_swd_05',
    sourceFrame: 22,
  },
  {
    id: 'pose_swd_aura',
    name: 'Cold Blood-Flick Sheathe Aura',
    shortName: 'Cold Blade Aura',
    category: 'sword',
    categoryLabel: 'Sword & Katana',
    weaponMode: 'katana',
    tagline: 'Ice-cold post-slash Shonen swordsman stance letting the blade hang low with quiet dominance.',
    sourceClipId: 'aura_swd_05',
    sourceFrame: 42,
  },

  // =========================================================================
  // 4. QUINCY ARCHER (REISHI BOW POSES)
  // =========================================================================
  {
    id: 'pose_bow_fulldraw',
    name: 'Sternritter Full-Draw Lock',
    shortName: 'Full-Draw Sniper',
    category: 'bow',
    categoryLabel: 'Quincy Archer',
    weaponMode: 'reishiBow',
    tagline: 'Poised long-range Quincy archer stance at full Reishi bowstring draw locked dead-center.',
    sourceClipId: 'quincy_v01',
    sourceFrame: 11,
    stagePos: [0, 0, -2.0],
  },
  {
    id: 'pose_bow_kneelsnipe',
    name: 'Flank Kneeling Sniper Aim',
    shortName: 'Kneel Snipe',
    category: 'bow',
    categoryLabel: 'Quincy Archer',
    weaponMode: 'reishiBow',
    tagline: 'Tactical low knee-drop flank aim lining up a lethal glowing spirit arrow.',
    sourceClipId: 'quincy_02',
    sourceFrame: 34,
    stagePos: [-1.15, 0, -1.35],
    stageYawDeg: 32,
  },
  {
    id: 'pose_bow_lichtregen',
    name: 'Licht Regen Skyward Rain Charge',
    shortName: 'Licht Regen Aim',
    category: 'bow',
    categoryLabel: 'Quincy Archer',
    weaponMode: 'reishiBow',
    tagline: 'Aiming the Reishi Bow high toward the heavens to summon a sacred storm of spirit arrows.',
    sourceClipId: 'quincy_05',
    sourceFrame: 24,
    stagePos: [0, 1.35, -1.65],
  },
  {
    id: 'pose_bow_colddrop',
    name: 'Cold Turn-Away Bow Drop',
    shortName: 'Cold Bow Walk-Off',
    category: 'bow',
    categoryLabel: 'Quincy Archer',
    weaponMode: 'reishiBow',
    tagline: 'Unbothered Sternritter turn-away stance lowering the Spirit Bow after a piercing cannon shot.',
    sourceClipId: 'quincy_h04',
    sourceFrame: 50,
    stagePos: [0, 0, -2.0],
  },

  // =========================================================================
  // 5. DUAL GUNSLINGER (ZERO-G & GUN-KATA POSES)
  // =========================================================================
  {
    id: 'pose_gun_upsidedown',
    name: 'Zero-G Upside-Down Hang Shot',
    shortName: 'Upside-Down Shot',
    category: 'pistols',
    categoryLabel: 'Dual Pistols',
    weaponMode: 'dualPistols',
    tagline: 'Suspended completely upside-down in mid-air with scissored legs overhead blasting both pistols!',
    sourceClipId: 'gun_a02',
    sourceFrame: 29,
    stagePos: [0, 0, -1.75],
  },
  {
    id: 'pose_gun_cartwheel',
    name: 'Cartwheel Inverted V-Split Fire',
    shortName: 'Cartwheel Split',
    category: 'pistols',
    categoryLabel: 'Dual Pistols',
    weaponMode: 'dualPistols',
    tagline: 'Mid-cartwheel completely inverted V-split silhouette firing Silver Wolf & Ebony Fang sideways!',
    sourceClipId: 'gun_a01',
    sourceFrame: 25,
    stagePos: [-0.75, 0, -1.70],
    stageYawDeg: 18,
  },
  {
    id: 'pose_gun_backflip',
    name: 'Backflip Apex Dual-Fire',
    shortName: 'Backflip Apex',
    category: 'pistols',
    categoryLabel: 'Dual Pistols',
    weaponMode: 'dualPistols',
    tagline: 'Frozen upside-down at the peak of an evasive space-creating backflip raining overhead gunfire!',
    sourceClipId: 'gun_a03',
    sourceFrame: 27,
    stagePos: [0, 0, -2.35],
  },
  {
    id: 'pose_gun_xcross',
    name: 'Gun-Kata Cross-Arm X-Lock',
    shortName: 'Cross-Arm X-Lock',
    category: 'pistols',
    categoryLabel: 'Dual Pistols',
    weaponMode: 'dualPistols',
    tagline: 'Signature Shonen crossed-arms twin-pistol firing pose locking both barrels dead-center.',
    sourceClipId: 'gun_01',
    sourceFrame: 34,
    stagePos: [0, 0, -1.95],
  },
  {
    id: 'pose_gun_smokeblow',
    name: 'Cold Barrel Smoke-Blow Aura',
    shortName: 'Smoke-Blow Aura',
    category: 'pistols',
    categoryLabel: 'Dual Pistols',
    weaponMode: 'dualPistols',
    tagline: 'Ice-cold gunslinger finisher aura raising Ebony Fang by the chin while Silver Wolf rests low.',
    sourceClipId: 'gun_a04',
    sourceFrame: 62,
    stagePos: [0, 0, -1.90],
  },
  {
    id: 'pose_gun_kneeslide',
    name: 'Low Knee-Slide Twin Aim',
    shortName: 'Knee-Slide Aim',
    category: 'pistols',
    categoryLabel: 'Dual Pistols',
    weaponMode: 'dualPistols',
    tagline: 'Slick low anime knee-slide locking both spirit pistols forward from floor level.',
    sourceClipId: 'gun_b02',
    sourceFrame: 22,
    stagePos: [-0.55, 0, -1.65],
    stageYawDeg: 16,
  },
];

/**
 * Resolves any PoseSpec (bespoke custom stance OR exact action freeze-frame extracted from any clip)
 * into a live, scrubbable, mirror-aware, export-ready CombatSolvedTrack!
 */
export function solveCombatPoseTrack(
  pose: CombatPoseSpec,
  allClips: CombatClipSpec[],
  solvedTrackMap: Map<string, CombatSolvedTrack>,
  tuning: CombatTuningOptions,
): CombatSolvedTrack {
  // Case 1: Bespoke custom stance / aura clip with gentle alive breathing
  if (pose.customClip) {
    return solveCombatClipTrack(pose.customClip, allClips, tuning);
  }

  // Case 2: Exact freeze-frame extracted from an existing solved clip track!
  const srcTrack = pose.sourceClipId ? solvedTrackMap.get(pose.sourceClipId) : undefined;
  const fallbackTrack = solvedTrackMap.values().next().value as CombatSolvedTrack;
  const targetTrack = srcTrack ?? fallbackTrack;
  const safeF = Math.max(
    0,
    Math.min(targetTrack.frames.length - 1, pose.sourceFrame ?? Math.floor(targetTrack.frames.length / 2)),
  );
  const frozenFrame: CombatSolvedFrame = targetTrack.frames[safeF];

  const poseClip: CombatClipSpec = {
    id: pose.id,
    clipName: `Pose_${pose.id.replace(/^pose_/, '')}`,
    title: pose.name,
    shortTitle: pose.shortName,
    category:
      pose.weaponMode === 'dualPistols'
        ? 'gunslinger'
        : pose.weaponMode === 'reishiBow'
          ? 'quincy'
          : pose.weaponMode === 'katana'
            ? 'soulreaper'
            : 'special',
    categoryLabel: `Pose · ${pose.categoryLabel}`,
    unityRole: 'utility',
    styleGroup: 'PoseLibrary',
    weaponMode: pose.weaponMode,
    frames: 30,
    contacts: [],
    cancel: 0,
    recover: 0,
    limbs: targetTrack.clip.limbs,
    isLoop: true,
    notes: pose.tagline,
    stageChoreography: pose.stagePos
      ? { fighterPos: pose.stagePos, fighterYawDeg: pose.stageYawDeg ?? 0 }
      : targetTrack.clip.stageChoreography?.fighterPos
        ? {
            fighterPos: targetTrack.clip.stageChoreography.fighterPos,
            fighterYawDeg: targetTrack.clip.stageChoreography.fighterYawDeg ?? 0,
          }
        : undefined,
    keyframes: [cloneCombatKeyframe(COMBAT_STANCE, 0)],
  };

  // Hold the exact frozen skeletal frame cleanly across 31 frames (0.5s clean Unity/Blender pose hold!)
  const heldFrames: CombatSolvedFrame[] = [];
  for (let f = 0; f <= 30; f++) {
    heldFrames.push({ ...frozenFrame, frame: f });
  }

  return {
    clip: poseClip,
    frames: heldFrames,
    effectiveContacts: [],
    effectiveCancel: 0,
    effectiveRecover: 0,
    effectiveTotalFrames: 30,
    contactReachM: targetTrack.contactReachM,
    contactVelocityMps: 0,
  };
}
