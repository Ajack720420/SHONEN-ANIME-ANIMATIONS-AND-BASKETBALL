import { Vec3Tuple } from '../animation/rigSpec';
import {
  CombatClipSpec,
  CombatEasing,
  CombatHandPose,
  CombatKeyframe,
} from './combatRigSpec';
import { COMBAT_STANCE, cloneCombatKeyframe } from './combatSolver';

interface AcroGunKeyPatch {
  frame: number;
  ease?: CombatEasing;
  hipsPos?: Vec3Tuple;
  hipsRot?: Vec3Tuple;
  spineRot?: Vec3Tuple;
  spine1Rot?: Vec3Tuple;
  spine2Rot?: Vec3Tuple;
  neckRot?: Vec3Tuple;
  headRot?: Vec3Tuple;
  lArm?: Vec3Tuple;
  lPole?: Vec3Tuple;
  lClav?: [number, number];
  lWrist?: Vec3Tuple;
  rArm?: Vec3Tuple;
  rPole?: Vec3Tuple;
  rClav?: [number, number];
  rWrist?: Vec3Tuple;
  lFoot?: Vec3Tuple;
  lFootPole?: Vec3Tuple;
  lPlanted?: boolean;
  lYaw?: number;
  lPitch?: number;
  rFoot?: Vec3Tuple;
  rFootPole?: Vec3Tuple;
  rPlanted?: boolean;
  rYaw?: number;
  rPitch?: number;
  lHand?: CombatHandPose;
  rHand?: CombatHandPose;
}

function apose(p: AcroGunKeyPatch): CombatKeyframe {
  const k = cloneCombatKeyframe(COMBAT_STANCE, p.frame);
  if (p.ease) k.ease = p.ease;
  if (p.hipsPos) k.hipsPos = p.hipsPos;
  if (p.hipsRot) k.hipsRot = p.hipsRot;
  if (p.spineRot) k.spineRot = p.spineRot;
  if (p.spine1Rot) k.spine1Rot = p.spine1Rot;
  if (p.spine2Rot) k.spine2Rot = p.spine2Rot;
  if (p.neckRot) k.neckRot = p.neckRot;
  if (p.headRot) k.headRot = p.headRot;
  if (p.lArm) k.leftArmIK.target = p.lArm;
  if (p.lPole) k.leftArmIK.pole = p.lPole;
  if (p.lClav) k.leftArmIK.clavicle = p.lClav;
  if (p.lWrist) k.leftArmIK.wristDeg = p.lWrist;
  if (p.rArm) k.rightArmIK.target = p.rArm;
  if (p.rPole) k.rightArmIK.pole = p.rPole;
  if (p.rClav) k.rightArmIK.clavicle = p.rClav;
  if (p.rWrist) k.rightArmIK.wristDeg = p.rWrist;
  if (p.lFoot) k.leftFootIK.target = p.lFoot;
  if (p.lFootPole) k.leftFootIK.pole = p.lFootPole;
  if (p.lPlanted !== undefined) k.leftFootIK.planted = p.lPlanted;
  if (p.lYaw !== undefined) k.leftFootIK.yawDeg = p.lYaw;
  if (p.lPitch !== undefined) k.leftFootIK.pitchDeg = p.lPitch;
  if (p.rFoot) k.rightFootIK.target = p.rFoot;
  if (p.rFootPole) k.rightFootIK.pole = p.rFootPole;
  if (p.rPlanted !== undefined) k.rightFootIK.planted = p.rPlanted;
  if (p.rYaw !== undefined) k.rightFootIK.yawDeg = p.rYaw;
  if (p.rPitch !== undefined) k.rightFootIK.pitchDeg = p.rPitch;
  if (p.lHand) k.leftHandPose = p.lHand;
  if (p.rHand) k.rightHandPose = p.rHand;
  return k;
}

function acroStanceEnd(
  frame: number,
  pitchOffsetDeg = 0,
  yawOffsetDeg = 0,
  rollOffsetDeg = 0,
): CombatKeyframe {
  const k = cloneCombatKeyframe(COMBAT_STANCE, frame);
  k.ease = 'io2';
  k.hipsRot = [
    k.hipsRot[0] + pitchOffsetDeg,
    k.hipsRot[1] + yawOffsetDeg,
    k.hipsRot[2] + rollOffsetDeg,
  ];
  return k;
}

// =============================================================================
// DUAL GUNSLINGER ACROBATIC PACK: ZERO-G GUN-FU (gun_a01..gun_a04)
// True Shonen / Dante / Matrix acrobatic dual-pistol techniques (ZERO teleports):
//   1. Sidestep Cartwheel Crossfire (full 360° lateral cartwheel gliding sideways while shooting!)
//   2. Upside-Down Jump Rain-Barrage (leaps high, hangs completely upside-down raining dual-pistol fire!)
//   3. Space-Creating Backflip Retreat Volley (full 360° retreating backflip gliding back & firing!)
//   4. Zero-G Inverted Dive Cannon & Cold Aura Landing (inverted mid-air Twin Cannon finisher!)
// =============================================================================
export const GUNSLINGER_CLIPS_ACRO: CombatClipSpec[] = [
  // ---------------------------------------------------------------------------
  // 1. SIDESTEP CARTWHEEL CROSSFIRE (gun_a01)
  // Full 360° lateral cartwheel (hipsRot Z: 0 -> 90 -> 180 -> 270 -> 360) gliding
  // smoothly sideways across the arena while firing alternating & upside-down shots!
  // ---------------------------------------------------------------------------
  {
    id: 'gun_a01',
    clipName: 'Gunslinger_A01_CartwheelSidestepFire',
    title: '★ Zero-G 1 · Cartwheel Sidestep Crossfire',
    shortTitle: '★ Cartwheel Sidestep Fire',
    category: 'gunslinger',
    categoryLabel: 'Dual Pistols',
    styleGroup: 'ZeroGAcroGunFu',
    weaponMode: 'dualPistols',
    fullAcrobaticHips: true,
    unityRole: 'dashAttack',
    frames: 66,
    contacts: [15, 25, 35, 48],
    cancel: 56,
    recover: 61,
    limbs: ['LH', 'RH', 'RH', 'LH'],
    isLoop: false,
    notes:
      'Launches sideways into a full 360° lateral evasive cartwheel gliding across the arena (zero teleport), firing Silver Wolf on entry, crossing BOTH pistols upside-down at the cartwheel apex, snapping Ebony Fang on exit, and sticking a low crouch double-tap!',
    stageChoreography: {
      fighterPos: [0, 0, -1.95],
      fighterYawDeg: 0,
      teleportAtFrame: 7,
      teleportToPos: [-1.55, 0, -1.45],
      teleportToYawDeg: 36,
      dashFrames: 28,
    },
    rangedVolley: [
      { contactIndex: 0, style: 'pistolShot', hand: 'L', arrowCount: 1, colorHex: '#38bdf8' },
      { contactIndex: 1, style: 'dualCrossShot', hand: 'both', arrowCount: 2, colorHex: '#f43f5e' },
      { contactIndex: 2, style: 'pistolShot', hand: 'R', arrowCount: 1, colorHex: '#f59e0b' },
      { contactIndex: 3, style: 'dualCrossShot', hand: 'both', arrowCount: 2, colorHex: '#38bdf8' },
    ],
    keyframes: [
      // f0: Poised upright dual-pistol stance
      apose({
        frame: 0,
        ease: 'io2',
        lArm: [0.22, 1.06, 0.34],
        rArm: [-0.22, 1.04, 0.32],
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f6: Lateral push-off crouch leaning into cartwheel
      apose({
        frame: 6,
        ease: 'out2',
        hipsPos: [-0.06, 0.78, 0.02],
        hipsRot: [6, -6, 26],
        spineRot: [4, 2, 4],
        spine2Rot: [2, 2, 4],
        headRot: [-4, 4, -14],
        lArm: [0.06, 1.18, 0.44],
        rArm: [-0.30, 0.90, 0.38],
        lFoot: [0.18, 0.20, 0.10],
        lPlanted: false,
        rFoot: [-0.14, 0.07, -0.06],
        rPlanted: true,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f15 (CONTACT 1): Quarter-turn sideways horizontal cartwheel (Rz = 92°), Left arm high firing Silver Wolf!
      apose({
        frame: 15,
        ease: 'lin',
        hipsPos: [0.0, 1.16, 0.06],
        hipsRot: [4, 0, 92],
        spineRot: [2, 0, 2],
        spine2Rot: [2, 0, 0],
        headRot: [0, 0, -10],
        lArm: [-0.26, 1.32, 0.56],
        rArm: [-0.34, 0.78, 0.44],
        lFoot: [0.68, 1.48, -0.04],
        lPlanted: false,
        rFoot: [0.70, 0.90, -0.06],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f25 (CONTACT 2): COMPLETELY UPSIDE-DOWN CARTWHEEL APEX (Rz = 180°), wide V-split legs skyward, BOTH pistols blazing!
      apose({
        frame: 25,
        ease: 'lin',
        hipsPos: [0.0, 1.34, 0.06],
        hipsRot: [6, 0, 180],
        spineRot: [2, 0, 0],
        spine2Rot: [2, 0, 0],
        headRot: [-6, 0, 0],
        lArm: [-0.16, 0.92, 0.62],
        rArm: [0.16, 0.92, 0.62],
        lFoot: [-0.46, 2.04, -0.02],
        lPlanted: false,
        rFoot: [0.46, 2.02, 0.04],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f35 (CONTACT 3): Three-quarter exit roll (Rz = 268°), Right arm high blasting Ebony Fang!
      apose({
        frame: 35,
        ease: 'lin',
        hipsPos: [0.0, 1.14, 0.05],
        hipsRot: [4, 0, 268],
        spineRot: [2, 0, -2],
        spine2Rot: [2, 0, 0],
        headRot: [0, 0, 10],
        lArm: [0.34, 0.80, 0.46],
        rArm: [0.30, 1.30, 0.60],
        lFoot: [-0.62, 0.78, 0.08],
        lPlanted: false,
        rFoot: [-0.52, 1.44, -0.02],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f40: Pre-landing feet reaching down smoothly toward floor (Rz = 328°)
      apose({
        frame: 40,
        ease: 'lin',
        hipsPos: [0.0, 0.90, 0.06],
        hipsRot: [8, -6, 328],
        spineRot: [4, 2, 0],
        spine2Rot: [4, 4, 0],
        headRot: [-4, 4, 4],
        lArm: [0.28, 0.96, 0.52],
        rArm: [0.04, 1.18, 0.56],
        lFoot: [-0.08, 0.24, 0.18],
        lPlanted: false,
        rFoot: [-0.26, 0.30, -0.14],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f44: Low athletic crouch landing (Rz = 354°)
      apose({
        frame: 44,
        ease: 'io2',
        hipsPos: [0.0, 0.72, 0.06],
        hipsRot: [10, -10, 354],
        spineRot: [6, 4, 0],
        spine2Rot: [6, 6, 0],
        headRot: [-8, 6, 0],
        lArm: [0.24, 1.06, 0.56],
        rArm: [-0.22, 1.06, 0.56],
        lFoot: [0.22, 0.07, 0.26],
        lPlanted: true,
        rFoot: [-0.20, 0.07, -0.22],
        rPlanted: true,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f48 (CONTACT 4): Low Gunslinger Crouch Twin-Tap Burst!
      apose({
        frame: 48,
        ease: 'out3',
        hipsPos: [0.0, 0.76, 0.08],
        hipsRot: [8, -12, 358],
        spineRot: [4, 6, 0],
        spine2Rot: [4, 6, 0],
        headRot: [-6, 6, 0],
        lArm: [0.18, 1.10, 0.68],
        rArm: [-0.18, 1.10, 0.68],
        lFoot: [0.22, 0.07, 0.26],
        lPlanted: true,
        rFoot: [-0.20, 0.07, -0.22],
        rPlanted: true,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f55: Smooth unplanted step transition back to stance
      apose({
        frame: 55,
        ease: 'io2',
        hipsPos: [0.0, 0.88, 0.02],
        hipsRot: [5, -18, 360],
        spineRot: [2, 6, 0],
        spine2Rot: [2, 8, 0],
        lArm: [0.22, 1.24, 0.44],
        rArm: [-0.18, 1.22, 0.36],
        lFoot: [0.16, 0.12, 0.28],
        lPlanted: false,
        rFoot: [-0.18, 0.10, -0.26],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      acroStanceEnd(66, 0, 0, 360),
    ],
  },

  // ---------------------------------------------------------------------------
  // 2. UPSIDE-DOWN JUMP RAIN-BARRAGE (gun_a02)
  // Vaults high into mid-air, flips COMPLETELY UPSIDE-DOWN (Rz = 180°, Rx = 24°)
  // with extended hang-time raining rapid dual-pistol fire downward at the dummy!
  // ---------------------------------------------------------------------------
  {
    id: 'gun_a02',
    clipName: 'Gunslinger_A02_UpsideDownJumpShot',
    title: '★ Zero-G 2 · Upside-Down Jump Rain-Barrage',
    shortTitle: '★ Upside-Down Jump Shot',
    category: 'gunslinger',
    categoryLabel: 'Dual Pistols',
    styleGroup: 'ZeroGAcroGunFu',
    weaponMode: 'dualPistols',
    fullAcrobaticHips: true,
    unityRole: 'airSmash',
    frames: 74,
    contacts: [22, 29, 36, 44],
    cancel: 62,
    recover: 68,
    limbs: ['RH', 'LH', 'RH', 'LH'],
    isLoop: false,
    notes:
      'Explodes high into mid-air and hangs completely upside-down with scissored legs overhead — unleashing an alternating right-left inverted double-tap, a blistering upside-down Gun-Kata bullet rain, and a wide twin-pistol blast before flipping back onto both feet!',
    stageChoreography: {
      fighterPos: [-1.55, 0, -1.45],
      fighterYawDeg: 36,
      teleportAtFrame: 8,
      teleportToPos: [0, 0, -1.75],
      teleportToYawDeg: 0,
      dashFrames: 22,
    },
    rangedVolley: [
      { contactIndex: 0, style: 'pistolShot', hand: 'R', arrowCount: 2, colorHex: '#f59e0b' },
      { contactIndex: 1, style: 'pistolShot', hand: 'L', arrowCount: 2, colorHex: '#38bdf8' },
      { contactIndex: 2, style: 'gunKataBarrage', hand: 'both', arrowCount: 5, colorHex: '#f43f5e' },
      { contactIndex: 3, style: 'dualCrossShot', hand: 'both', arrowCount: 2, colorHex: '#38bdf8' },
    ],
    keyframes: [
      // f0: Stance start
      apose({
        frame: 0,
        ease: 'io2',
        lArm: [0.20, 1.12, 0.36],
        rArm: [-0.20, 1.10, 0.34],
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f7: Explosive deep spring crouch loading vertical jump
      apose({
        frame: 7,
        ease: 'out2',
        hipsPos: [0.0, 0.64, -0.04],
        hipsRot: [18, -10, 6],
        spineRot: [8, 4, 0],
        spine2Rot: [8, 4, 0],
        headRot: [-14, 6, 0],
        lArm: [0.32, 0.90, 0.16],
        rArm: [-0.32, 0.90, 0.16],
        lFoot: [0.16, 0.07, 0.24],
        lPlanted: true,
        rFoot: [-0.18, 0.07, -0.20],
        rPlanted: true,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f14: Skyward vault half-inversion (Rz = 94°)
      apose({
        frame: 14,
        ease: 'io2',
        hipsPos: [0.0, 1.42, 0.04],
        hipsRot: [12, 0, 94],
        spineRot: [4, 0, 0],
        spine2Rot: [4, 0, 0],
        headRot: [-4, 0, -6],
        lArm: [-0.30, 1.48, 0.46],
        rArm: [-0.32, 1.12, 0.46],
        lFoot: [0.52, 1.72, -0.08],
        lPlanted: false,
        rFoot: [0.56, 1.24, 0.08],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f22 (CONTACT 1): COMPLETELY UPSIDE-DOWN HANG-TIME! Right pistol whips downward-forward firing!
      apose({
        frame: 22,
        ease: 'out3',
        hipsPos: [0.0, 1.80, 0.08],
        hipsRot: [20, 0, 180],
        spineRot: [4, -4, 0],
        spine2Rot: [6, -6, 0],
        headRot: [-14, 6, 0],
        lArm: [-0.24, 1.18, 0.56],
        rArm: [0.18, 1.04, 0.68],
        lFoot: [-0.26, 2.40, -0.18],
        lPlanted: false,
        rFoot: [0.24, 2.20, 0.16],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f29 (CONTACT 2): UPSIDE-DOWN SCISSOR-SWAP! Left pistol snaps downward-forward!
      apose({
        frame: 29,
        ease: 'out3',
        hipsPos: [0.0, 1.84, 0.10],
        hipsRot: [24, 0, 180],
        spineRot: [4, 4, 0],
        spine2Rot: [6, 6, 0],
        headRot: [-16, -6, 0],
        lArm: [-0.18, 1.02, 0.70],
        rArm: [0.24, 1.18, 0.56],
        lFoot: [-0.22, 2.22, 0.18],
        lPlanted: false,
        rFoot: [0.28, 2.44, -0.16],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f36 (CONTACT 3): UPSIDE-DOWN X-CROSS GUN-KATA BULLET RAIN! (5-shot flurry while suspended inverted!)
      apose({
        frame: 36,
        ease: 'out3',
        hipsPos: [0.0, 1.78, 0.12],
        hipsRot: [26, 0, 180],
        spineRot: [6, 0, 0],
        spine2Rot: [6, 0, 0],
        headRot: [-18, 0, 0],
        lArm: [0.04, 0.96, 0.68],
        rArm: [-0.04, 1.00, 0.68],
        lFoot: [-0.34, 2.34, -0.10],
        lPlanted: false,
        rFoot: [0.34, 2.34, 0.10],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f44 (CONTACT 4): UPSIDE-DOWN WIDE TWIN BLAST before flipping upright!
      apose({
        frame: 44,
        ease: 'out3',
        hipsPos: [0.0, 1.64, 0.10],
        hipsRot: [22, 0, 180],
        spineRot: [4, 0, 0],
        spine2Rot: [4, 0, 0],
        headRot: [-14, 0, 0],
        lArm: [-0.26, 0.90, 0.66],
        rArm: [0.26, 0.90, 0.66],
        lFoot: [-0.40, 2.20, 0.04],
        lPlanted: false,
        rFoot: [0.40, 2.20, -0.04],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f51: Smooth descent unflip roll (Rz = 272°)
      apose({
        frame: 51,
        ease: 'lin',
        hipsPos: [0.0, 1.24, 0.06],
        hipsRot: [10, 0, 272],
        spineRot: [4, 0, 0],
        spine2Rot: [4, 0, 0],
        headRot: [-4, 0, 6],
        lArm: [0.34, 1.02, 0.44],
        rArm: [0.32, 1.34, 0.46],
        lFoot: [-0.48, 0.64, 0.06],
        lPlanted: false,
        rFoot: [-0.42, 1.08, -0.04],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f55: Smooth pre-touchdown descent (Rz = 328°)
      apose({
        frame: 55,
        ease: 'lin',
        hipsPos: [0.0, 0.94, 0.05],
        hipsRot: [11, -8, 328],
        spineRot: [5, 2, 0],
        spine2Rot: [5, 4, 0],
        headRot: [-6, 4, 2],
        lArm: [0.30, 1.02, 0.48],
        rArm: [0.02, 1.18, 0.50],
        lFoot: [-0.06, 0.24, 0.18],
        lPlanted: false,
        rFoot: [-0.26, 0.30, -0.14],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f58: Crisp superhero touchdown crouch (Rz = 358°)
      apose({
        frame: 58,
        ease: 'io2',
        hipsPos: [0.0, 0.70, 0.04],
        hipsRot: [12, -14, 358],
        spineRot: [6, 4, 0],
        spine2Rot: [6, 6, 0],
        headRot: [-8, 8, 0],
        lArm: [0.26, 1.02, 0.52],
        rArm: [-0.26, 1.02, 0.52],
        lFoot: [0.22, 0.07, 0.26],
        lPlanted: true,
        rFoot: [-0.20, 0.07, -0.22],
        rPlanted: true,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f64: Smooth unplanted step transition to stance
      apose({
        frame: 64,
        ease: 'io2',
        hipsPos: [0.0, 0.88, 0.02],
        hipsRot: [6, -18, 360],
        spineRot: [2, 6, 0],
        spine2Rot: [2, 8, 0],
        lArm: [0.20, 1.24, 0.42],
        rArm: [-0.16, 1.22, 0.34],
        lFoot: [0.16, 0.12, 0.28],
        lPlanted: false,
        rFoot: [-0.18, 0.10, -0.26],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      acroStanceEnd(74, 0, 0, 360),
    ],
  },

  // ---------------------------------------------------------------------------
  // 3. SPACE-CREATING BACKFLIP RETREAT VOLLEY (gun_a03)
  // Full 360° evasive backward flip (hipsRot X: 4 -> -85 -> -178 -> -275 -> -356)
  // gliding smoothly BACKWARD 1.25m to create space while blazing twin pistols!
  // ---------------------------------------------------------------------------
  {
    id: 'gun_a03',
    clipName: 'Gunslinger_A03_BackflipSpaceCreator',
    title: '★ Zero-G 3 · Backflip Space-Creator Volley',
    shortTitle: '★ Backflip Retreat Fire',
    category: 'gunslinger',
    categoryLabel: 'Dual Pistols',
    styleGroup: 'ZeroGAcroGunFu',
    weaponMode: 'dualPistols',
    fullAcrobaticHips: true,
    unityRole: 'dashAttack',
    frames: 68,
    contacts: [10, 27, 47],
    cancel: 57,
    recover: 62,
    limbs: ['RH', 'LH', 'RH'],
    isLoop: false,
    notes:
      'Fires a pinning double-tap at takeoff, explodes backward into a full 360° aerial backflip gliding 1.25m away to create space (zero teleport), rains an overhead inverted Gun-Kata burst mid-backflip, and sticks a low gunslinger crouch X-shot on landing!',
    stageChoreography: {
      fighterPos: [0, 0, -1.75],
      fighterYawDeg: 0,
      teleportAtFrame: 10,
      teleportToPos: [0, 0, -2.95],
      teleportToYawDeg: 0,
      dashFrames: 28,
    },
    rangedVolley: [
      { contactIndex: 0, style: 'dualCrossShot', hand: 'both', arrowCount: 2, colorHex: '#f59e0b' },
      { contactIndex: 1, style: 'gunKataBarrage', hand: 'both', arrowCount: 4, colorHex: '#38bdf8' },
      { contactIndex: 2, style: 'dualCrossShot', hand: 'both', arrowCount: 2, colorHex: '#f43f5e' },
    ],
    keyframes: [
      // f0: Stance start
      apose({
        frame: 0,
        ease: 'io2',
        lArm: [0.22, 1.12, 0.36],
        rArm: [-0.22, 1.10, 0.36],
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f5: Deep spring dip coiled to launch backward
      apose({
        frame: 5,
        ease: 'out2',
        hipsPos: [0.0, 0.70, 0.04],
        hipsRot: [10, -10, 0],
        spineRot: [6, 4, 0],
        spine2Rot: [6, 4, 0],
        headRot: [-8, 6, 0],
        lArm: [0.24, 1.04, 0.44],
        rArm: [-0.24, 1.04, 0.44],
        lFoot: [0.16, 0.07, 0.24],
        lPlanted: true,
        rFoot: [-0.18, 0.07, -0.22],
        rPlanted: true,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f10 (CONTACT 1): Takeoff pinning twin-shot pushing off backward! (reach ~0.58m!)
      apose({
        frame: 10,
        ease: 'io2',
        hipsPos: [0.0, 1.06, 0.06],
        hipsRot: [-22, -4, 0],
        spineRot: [-6, 0, 0],
        spine2Rot: [-6, 0, 0],
        headRot: [12, 0, 0],
        lArm: [0.20, 1.38, 0.46],
        rArm: [-0.20, 1.38, 0.48],
        lFoot: [0.18, 0.30, 0.28],
        lPlanted: false,
        rFoot: [-0.18, 0.24, 0.14],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f18: Backflip Quarter 1 (Rx = -92°): horizontal face-up whipping backward, arms aiming up-forward!
      apose({
        frame: 18,
        ease: 'lin',
        hipsPos: [0.0, 1.48, 0.0],
        hipsRot: [-92, 0, 0],
        spineRot: [-4, 0, 0],
        spine2Rot: [-4, 0, 0],
        headRot: [8, 0, 0],
        lArm: [0.26, 1.88, -0.10],
        rArm: [-0.26, 1.88, -0.10],
        lFoot: [0.18, 1.36, 0.62],
        lPlanted: false,
        rFoot: [-0.18, 1.54, 0.54],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f22: Backflip Upper-Arc Transition (Rx = -135°): arms sweep smoothly wide past head (zero torso pinch!)
      apose({
        frame: 22,
        ease: 'lin',
        hipsPos: [0.0, 1.60, 0.0],
        hipsRot: [-135, 0, 0],
        spineRot: [-4, 0, 0],
        spine2Rot: [-4, 0, 0],
        headRot: [10, 0, 0],
        lArm: [0.30, 1.46, -0.58],
        rArm: [-0.30, 1.46, -0.58],
        lFoot: [0.18, 1.92, 0.34],
        lPlanted: false,
        rFoot: [-0.18, 2.02, 0.38],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f27 (CONTACT 2): COMPLETELY UPSIDE-DOWN BACKFLIP APEX (Rx = -178°)! Arms extended overhead downward firing rapid stream!
      apose({
        frame: 27,
        ease: 'lin',
        hipsPos: [0.0, 1.66, 0.0],
        hipsRot: [-178, 0, 0],
        spineRot: [-4, 0, 0],
        spine2Rot: [-4, 0, 0],
        headRot: [10, 0, 0],
        lArm: [0.26, 0.88, -0.26],
        rArm: [-0.26, 0.88, -0.26],
        lFoot: [0.18, 2.28, -0.18],
        lPlanted: false,
        rFoot: [-0.18, 2.22, 0.14],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f32: Backflip Exit-Arc Transition (Rx = -224°): arms swing cleanly down-forward around shoulders!
      apose({
        frame: 32,
        ease: 'lin',
        hipsPos: [0.0, 1.54, 0.01],
        hipsRot: [-224, 0, 0],
        spineRot: [0, 0, 0],
        spine2Rot: [0, 0, 0],
        headRot: [2, 0, 0],
        lArm: [0.30, 0.86, 0.24],
        rArm: [-0.30, 0.86, 0.24],
        lFoot: [0.18, 1.76, -0.52],
        lPlanted: false,
        rFoot: [-0.18, 1.62, -0.44],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f36: Backflip Quarter 3 (Rx = -270°): legs snapping down toward mat, arms swinging forward-down!
      apose({
        frame: 36,
        ease: 'lin',
        hipsPos: [0.0, 1.36, 0.02],
        hipsRot: [-270, 0, 0],
        spineRot: [4, 0, 0],
        spine2Rot: [4, 0, 0],
        headRot: [-6, 0, 0],
        lArm: [0.24, 1.06, 0.56],
        rArm: [-0.24, 1.06, 0.56],
        lFoot: [0.18, 1.00, -0.52],
        lPlanted: false,
        rFoot: [-0.18, 0.78, -0.44],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f40: Pre-landing feet swinging cleanly under hips (Rx = -320°)
      apose({
        frame: 40,
        ease: 'lin',
        hipsPos: [0.0, 0.96, 0.03],
        hipsRot: [-320, -6, 0],
        spineRot: [5, 2, 0],
        spine2Rot: [5, 4, 0],
        headRot: [-7, 4, 0],
        lArm: [0.24, 1.04, 0.56],
        rArm: [-0.24, 1.04, 0.56],
        lFoot: [0.20, 0.28, -0.06],
        lPlanted: false,
        rFoot: [-0.20, 0.24, -0.30],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f43: Solid athletic landing crouch at newly created long range (Rx = -350°)
      apose({
        frame: 43,
        ease: 'io2',
        hipsPos: [0.0, 0.72, 0.04],
        hipsRot: [-348, -12, 0],
        spineRot: [6, 4, 0],
        spine2Rot: [6, 6, 0],
        headRot: [-8, 8, 0],
        lArm: [0.24, 1.04, 0.56],
        rArm: [-0.24, 1.04, 0.56],
        lFoot: [0.22, 0.07, 0.26],
        lPlanted: true,
        rFoot: [-0.20, 0.07, -0.22],
        rPlanted: true,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f47 (CONTACT 3): Touchdown Low-Crouch Twin-Shot!
      apose({
        frame: 47,
        ease: 'out3',
        hipsPos: [0.0, 0.76, 0.08],
        hipsRot: [-352, -14, 0],
        spineRot: [4, 6, 0],
        spine2Rot: [4, 6, 0],
        headRot: [-6, 6, 0],
        lArm: [0.18, 1.12, 0.68],
        rArm: [-0.18, 1.12, 0.68],
        lFoot: [0.22, 0.07, 0.26],
        lPlanted: true,
        rFoot: [-0.20, 0.07, -0.22],
        rPlanted: true,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f56: Unplanted step transition smoothly back to stance
      apose({
        frame: 56,
        ease: 'io2',
        hipsPos: [0.0, 0.88, 0.02],
        hipsRot: [-355, -18, 0],
        spineRot: [2, 6, 0],
        spine2Rot: [2, 8, 0],
        lArm: [0.20, 1.24, 0.42],
        rArm: [-0.16, 1.22, 0.34],
        lFoot: [0.16, 0.12, 0.28],
        lPlanted: false,
        rFoot: [-0.18, 0.10, -0.26],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      acroStanceEnd(68, -360, 0, 0),
    ],
  },

  // ---------------------------------------------------------------------------
  // 4. ZERO-G INVERTED DIVE CANNON & COLD AURA LANDING (gun_a04)
  // Closes from long range in an opposite-direction inverted dive flip (Rz = -180°),
  // unleashes a devastating upside-down Twin Spirit-Cero Cannon, lands in a hero crouch,
  // and rises into a cold barrel-smoke aura pose!
  // ---------------------------------------------------------------------------
  {
    id: 'gun_a04',
    clipName: 'Gunslinger_A04_InvertedDiveFinisher',
    title: '★ Zero-G 4 · Inverted Dive Twin-Cannon Finisher',
    shortTitle: '★ Inverted Dive Cannon',
    category: 'gunslinger',
    categoryLabel: 'Dual Pistols',
    styleGroup: 'ZeroGAcroGunFu',
    weaponMode: 'dualPistols',
    fullAcrobaticHips: true,
    unityRole: 'finisher',
    frames: 76,
    contacts: [12, 26, 36],
    cancel: 64,
    recover: 70,
    limbs: ['LH', 'RH', 'RH'],
    isLoop: false,
    notes:
      'Vaults off from long range firing an entry burst, barrel-inverts completely upside-down in mid-air raining rapid fire before unleashing a blazing Upside-Down Twin Spirit-Cero Cannon — sticking a low hero crouch and rising into an ice-cold smoke-blow aura pose!',
    stageChoreography: {
      fighterPos: [0, 0, -2.95],
      fighterYawDeg: 0,
      teleportAtFrame: 8,
      teleportToPos: [0.65, 0, -1.80],
      teleportToYawDeg: -16,
      dashFrames: 26,
    },
    rangedVolley: [
      { contactIndex: 0, style: 'pistolShot', hand: 'L', arrowCount: 2, colorHex: '#38bdf8' },
      { contactIndex: 1, style: 'gunKataBarrage', hand: 'both', arrowCount: 5, colorHex: '#f59e0b' },
      { contactIndex: 2, style: 'twinCannon', hand: 'both', arrowCount: 2, colorHex: '#f43f5e' },
    ],
    keyframes: [
      // f0: Stance start
      apose({
        frame: 0,
        ease: 'io2',
        lArm: [0.22, 1.12, 0.36],
        rArm: [-0.22, 1.10, 0.34],
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f6: Deep spring load
      apose({
        frame: 6,
        ease: 'out2',
        hipsPos: [0.0, 0.68, -0.02],
        hipsRot: [16, -8, -8],
        spineRot: [6, 4, 0],
        spine2Rot: [6, 4, 0],
        headRot: [-10, 6, 0],
        lArm: [0.26, 0.96, 0.34],
        rArm: [-0.26, 0.96, 0.34],
        lFoot: [0.16, 0.07, 0.24],
        lPlanted: true,
        rFoot: [-0.18, 0.07, -0.22],
        rPlanted: true,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f12 (CONTACT 1): Explosive leap takeoff firing Silver Wolf forward! (reach ~0.60m!)
      apose({
        frame: 12,
        ease: 'io2',
        hipsPos: [0.0, 1.18, 0.08],
        hipsRot: [10, -4, -36],
        spineRot: [4, 0, 0],
        spine2Rot: [4, 0, 0],
        headRot: [-6, 4, 8],
        lArm: [0.36, 1.32, 0.60],
        rArm: [-0.04, 1.50, 0.48],
        lFoot: [-0.16, 0.44, -0.10],
        lPlanted: false,
        rFoot: [-0.36, 0.62, 0.08],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f19: Quarter-roll into inverted dive (Rz = -94°)
      apose({
        frame: 19,
        ease: 'lin',
        hipsPos: [0.0, 1.54, 0.10],
        hipsRot: [16, 0, -94],
        spineRot: [4, 0, 0],
        spine2Rot: [4, 0, 0],
        headRot: [-6, 0, 6],
        lArm: [0.32, 1.24, 0.50],
        rArm: [0.30, 1.60, 0.50],
        lFoot: [-0.52, 1.34, 0.08],
        lPlanted: false,
        rFoot: [-0.54, 1.82, -0.08],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f26 (CONTACT 2): UPSIDE-DOWN INVERTED DIVE BARRAGE! (Rz = -180°, Rx = +24°)
      apose({
        frame: 26,
        ease: 'out3',
        hipsPos: [0.0, 1.84, 0.12],
        hipsRot: [24, 0, -180],
        spineRot: [6, 0, 0],
        spine2Rot: [6, 0, 0],
        headRot: [-16, 0, 0],
        lArm: [-0.22, 1.06, 0.68],
        rArm: [0.22, 1.06, 0.68],
        lFoot: [-0.28, 2.40, -0.14],
        lPlanted: false,
        rFoot: [0.28, 2.26, 0.16],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f31: Inverted Twin-Cannon Charge Coil (pistols pulled tight to inverted shoulders!)
      apose({
        frame: 31,
        ease: 'io2',
        hipsPos: [0.0, 1.80, 0.12],
        hipsRot: [26, 0, -180],
        spineRot: [6, 0, 0],
        spine2Rot: [6, 0, 0],
        headRot: [-16, 0, 0],
        lArm: [-0.28, 1.30, 0.44],
        rArm: [0.28, 1.30, 0.44],
        lFoot: [-0.36, 2.34, 0.02],
        lPlanted: false,
        rFoot: [0.36, 2.34, -0.02],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f36 (CONTACT 3): UPSIDE-DOWN TWIN SPIRIT-CERO CANNON! (Blazing parallel beam straight down-forward!)
      apose({
        frame: 36,
        ease: 'out3',
        hipsPos: [0.0, 1.72, 0.14],
        hipsRot: [28, 0, -180],
        spineRot: [6, 0, 0],
        spine2Rot: [8, 0, 0],
        headRot: [-18, 0, 0],
        lArm: [-0.12, 0.88, 0.72],
        rArm: [0.12, 0.88, 0.72],
        lFoot: [-0.42, 2.24, -0.06],
        lPlanted: false,
        rFoot: [0.42, 2.24, 0.06],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f44: Smooth unflip roll toward mat (Rz = -272°)
      apose({
        frame: 44,
        ease: 'lin',
        hipsPos: [0.0, 1.24, 0.06],
        hipsRot: [10, 0, -272],
        spineRot: [4, 0, 0],
        spine2Rot: [4, 0, 0],
        headRot: [-4, 0, -6],
        lArm: [-0.32, 1.32, 0.44],
        rArm: [-0.34, 1.00, 0.42],
        lFoot: [0.44, 1.08, -0.04],
        lPlanted: false,
        rFoot: [0.50, 0.64, 0.06],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f49: Pre-landing smooth unflip descent (Rz = -328°)
      apose({
        frame: 49,
        ease: 'lin',
        hipsPos: [0.0, 0.92, 0.05],
        hipsRot: [12, -8, -328],
        spineRot: [5, 2, 0],
        spine2Rot: [5, 4, 0],
        headRot: [-7, 4, -2],
        lArm: [0.02, 1.16, 0.46],
        rArm: [-0.30, 0.98, 0.44],
        lFoot: [0.28, 0.30, -0.12],
        lPlanted: false,
        rFoot: [0.08, 0.24, 0.16],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f52: Superhero low touchdown crouch (Rz = -358°)
      apose({
        frame: 52,
        ease: 'io2',
        hipsPos: [0.0, 0.68, 0.04],
        hipsRot: [14, -14, -358],
        spineRot: [6, 4, 0],
        spine2Rot: [6, 6, 0],
        headRot: [-10, 8, 0],
        lArm: [0.28, 0.96, 0.44],
        rArm: [-0.28, 0.96, 0.44],
        lFoot: [0.22, 0.07, 0.26],
        lPlanted: true,
        rFoot: [-0.20, 0.07, -0.22],
        rPlanted: true,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      // f62: Cold Shonen Aura-Farm Stand Pose (Right pistol raised by chin blowing barrel smoke, Left pistol relaxed low at hip!)
      apose({
        frame: 62,
        ease: 'io2',
        hipsPos: [0.0, 0.96, 0.0],
        hipsRot: [0, -26, -360],
        spineRot: [-2, 6, 0],
        spine2Rot: [-2, 10, 0],
        headRot: [2, 14, -4],
        lArm: [0.30, 0.88, 0.14],
        rArm: [-0.08, 1.50, 0.28],
        lFoot: [0.20, 0.12, 0.28],
        lPlanted: false,
        rFoot: [-0.20, 0.10, -0.26],
        rPlanted: false,
        lHand: 'tightFist',
        rHand: 'tightFist',
      }),
      acroStanceEnd(76, 0, 0, -360),
    ],
  },
];
