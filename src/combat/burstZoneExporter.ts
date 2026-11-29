import * as THREE from 'three';
import { buildZipArchive, ZipEntryInput } from '../animation/zipBuilder';
import { BoneName } from '../animation/rigSpec';
import {
  CANONICAL_BURST_MATCHUPS,
  BurstClashType,
  BurstFighterStance,
  BurstZoneMatchupSpec,
  resolveMatchupClip,
} from './burstZoneMatchups';
import {
  COMBAT_BONE_DEFS,
  COMBAT_FINGER_DEFS,
  CombatClipSpec,
  CombatHandPose,
  CombatSolvedFrame,
  CombatSolvedTrack,
  CombatTuningOptions,
  getCombatFingerLocalQuatThree,
} from './combatRigSpec';
import { generateShonenBlenderScript } from './combatExporter';
import { iPoseQuatToTPoseQuatThree } from './combatSolver';
import { RandomizerWeaponClass } from './comboRandomizer';
import { buildShonenFighterRig, FighterRigInstance } from './fighterRig';

const FPS = 60;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function r4(v: number): number {
  const n = Math.round(v * 10000) / 10000;
  return Object.is(n, -0) ? 0 : n;
}

function hexNumToCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

function sampleTrackFrame(track: CombatSolvedTrack, normT: number): CombatSolvedFrame {
  const total = Math.max(1, track.frames.length - 1);
  const idx = clamp(Math.round(clamp(normT, 0, 1) * total), 0, total);
  return track.frames[idx];
}

/**
 * Exact 1:1 mirror of BurstZoneViewport3D's DBZ Budokai non-linear speed curve:
 *  - 0.00..0.24: Hyper-snap 2.5x dash-in straight into clashAtNorm
 *  - 0.24..0.37: Crisp readable impact hitstop hold
 *  - 0.37..0.67: 2.8x blur-speed follow-through & rapid counter-strike re-engagement
 *  - 0.67..0.79: Second crisp clash-deflect hitstop beat
 *  - 0.79..1.00: Explosive follow-through launching into next round
 */
export function evalBurstHyperspaceNorm(
  rNorm: number,
  clashAt: number,
): { clipNorm: number; inHitstop: boolean; flurryIntensity: number } {
  const c = clamp(clashAt, 0.28, 0.68);
  if (rNorm < 0.24) {
    const u = smoothstep(0, 0.24, rNorm);
    return { clipNorm: lerp(0.05, c, u), inHitstop: false, flurryIntensity: 1.0 };
  }
  if (rNorm < 0.37) {
    const u = (rNorm - 0.24) / 0.13;
    return { clipNorm: lerp(c, Math.min(0.95, c + 0.045), u), inHitstop: true, flurryIntensity: 0.25 };
  }
  if (rNorm < 0.67) {
    const u = (rNorm - 0.37) / 0.3;
    if (u < 0.42) {
      return { clipNorm: lerp(c + 0.045, 0.96, u / 0.42), inHitstop: false, flurryIntensity: 1.35 };
    }
    const u2 = (u - 0.42) / 0.58;
    return { clipNorm: lerp(0.12, c, smoothstep(0, 1, u2)), inHitstop: false, flurryIntensity: 1.45 };
  }
  if (rNorm < 0.79) {
    const u = (rNorm - 0.67) / 0.12;
    return { clipNorm: lerp(c, Math.min(0.96, c + 0.05), u), inHitstop: true, flurryIntensity: 0.3 };
  }
  const u = (rNorm - 0.79) / 0.21;
  return { clipNorm: lerp(Math.min(0.96, c + 0.05), 1.0, u), inHitstop: false, flurryIntensity: 1.25 };
}

export interface UnityBurstTrajectorySample {
  frame: number;
  orbitDeg: number;
  heroPos: [number, number, number];
  rivalPos: [number, number, number];
  camFov: number;
  ghostOpacity: number;
  vortexSpeed: number;
  inHitstop: boolean;
}

export type UnityBurstCueType =
  | 'burstEnter'
  | 'shunpoWarp'
  | 'clashImpact'
  | 'projectileVolley'
  | 'projectileDeflect'
  | 'bowShieldFlare'
  | 'finisherImpact'
  | 'groundSlamKO';

export interface UnityBurstCueEvent {
  frame: number;
  type: UnityBurstCueType;
  side: 'hero' | 'rival' | 'both';
  clashType: BurstClashType;
  intensity: number;
  colorHex: string;
  localOffset: [number, number, number];
  label: string;
}

export interface UnityBurstPhaseTimeline {
  phaseName: string;
  totalFrames: number;
  heroClipName: string;
  rivalClipName: string;
  samples: UnityBurstTrajectorySample[];
  events: UnityBurstCueEvent[];
}

export interface UnityBurstChoreographyJSON {
  formatVersion: number;
  matchupId: string;
  title: string;
  subtitle: string;
  fps: number;
  mirror: boolean;
  weaponA: RandomizerWeaponClass;
  weaponB: RandomizerWeaponClass;
  colorAHex: string;
  colorBHex: string;
  engagementDistM: number;
  clashHeightM: number;
  heroFinisherTitle: string;
  heroFinisherTagline: string;
  heroLoserReaction: 'knockbackSpin' | 'skyLaunchDrop' | 'shatterKneel';
  rivalFinisherTitle: string;
  rivalFinisherTagline: string;
  rivalLoserReaction: 'knockbackSpin' | 'skyLaunchDrop' | 'shatterKneel';
  intro: UnityBurstPhaseTimeline;
  clashDuel: UnityBurstPhaseTimeline;
  heroWinBranch: UnityBurstPhaseTimeline;
  rivalWinBranch: UnityBurstPhaseTimeline;
}

export interface BakedBurstMatchupResult {
  matchup: BurstZoneMatchupSpec;
  tracks: CombatSolvedTrack[];
  choreography: UnityBurstChoreographyJSON;
}

/**
 * Extracts a full 52-bone Mixamo Palms-Down T-Pose CombatSolvedFrame directly from
 * a live posed FighterRigInstance (capturing ALL procedural layers: Bow-Shield Parry,
 * Gun-Kata Weave, procedural aiming, and articulated 22-bone KO defeat poses!).
 */
function captureRigPoseFrame(
  rig: FighterRigInstance,
  frameIndex: number,
  weapon: RandomizerWeaponClass,
  mirror: boolean,
  baseFrame: CombatSolvedFrame,
  isDefeated: boolean,
): CombatSolvedFrame {
  const localQuats = {} as Record<BoneName, [number, number, number, number]>;
  const rotations = {} as Record<BoneName, [number, number, number]>;
  const tPoseQuatsThree: Record<string, [number, number, number, number]> = {};
  const euler = new THREE.Euler(0, 0, 0, 'XYZ');

  for (const def of COMBAT_BONE_DEFS) {
    const q = rig.bones[def.name].quaternion;
    const tuple: [number, number, number, number] = [q.x, q.y, q.z, q.w];
    localQuats[def.name] = tuple;
    euler.setFromQuaternion(q, 'XYZ');
    rotations[def.name] = [euler.x, euler.y, euler.z];
    tPoseQuatsThree[`mixamorig:${def.name}`] = iPoseQuatToTPoseQuatThree(def.name, tuple);
  }

  // Hand poses: locked weapon grip while fighting, relaxed open palm when knocked out!
  let leftPose: CombatHandPose = isDefeated ? 'openPalm' : baseFrame.leftHandPose;
  let rightPose: CombatHandPose = isDefeated ? 'openPalm' : baseFrame.rightHandPose;
  if (!isDefeated) {
    if (weapon === 'pistols') {
      leftPose = 'tightFist';
      rightPose = 'tightFist';
    } else if (weapon === 'sword') {
      if (mirror) leftPose = 'tightFist';
      else rightPose = 'tightFist';
    } else if (weapon === 'bow') {
      if (mirror) rightPose = 'tightFist';
      else leftPose = 'tightFist';
    }
  }

  for (const f of COMBAT_FINGER_DEFS) {
    const p = f.side === 'L' ? leftPose : rightPose;
    tPoseQuatsThree[f.name] = getCombatFingerLocalQuatThree(f, p);
  }

  const hp = rig.bones.Hips.position;
  return {
    frame: frameIndex,
    hipsPos: [hp.x, hp.y, hp.z],
    rotations,
    localQuats,
    tPoseQuatsThree,
    leftHandPose: leftPose,
    rightHandPose: rightPose,
    strikeWorldPos: baseFrame.strikeWorldPos,
    leftFootMinY: baseFrame.leftFootMinY,
    rightFootMinY: baseFrame.rightFootMinY,
    leftFootXZ: baseFrame.leftFootXZ,
    rightFootXZ: baseFrame.rightFootXZ,
    leftPlanted: false,
    rightPlanted: false,
  };
}

/**
 * Enforces strict quaternion sign continuity across all 52 bones for smooth Unity/Blender curves.
 */
function enforceTrackSignContinuity(frames: CombatSolvedFrame[]): void {
  for (let i = 1; i < frames.length; i++) {
    const prev = frames[i - 1].tPoseQuatsThree;
    const cur = frames[i].tPoseQuatsThree;
    for (const bn of Object.keys(cur)) {
      const pq = prev[bn];
      const cq = cur[bn];
      if (!pq || !cq) continue;
      const dot = pq[0] * cq[0] + pq[1] * cq[1] + pq[2] * cq[2] + pq[3] * cq[3];
      if (dot < 0) {
        cur[bn] = [-cq[0], -cq[1], -cq[2], -cq[3]];
      }
    }
  }
}

function makeSyntheticTrack(
  clipName: string,
  title: string,
  weapon: RandomizerWeaponClass,
  frames: CombatSolvedFrame[],
  contacts: number[],
): CombatSolvedTrack {
  enforceTrackSignContinuity(frames);
  const totalFrames = Math.max(1, frames.length - 1);
  const weaponMode =
    weapon === 'sword'
      ? 'katana'
      : weapon === 'bow'
        ? 'reishiBow'
        : weapon === 'pistols'
          ? 'dualPistols'
          : 'unarmed';
  const clip: CombatClipSpec = {
    id: clipName.toLowerCase(),
    clipName,
    title,
    shortTitle: title,
    category: 'special',
    categoryLabel: 'Burst Zone',
    weaponMode,
    styleGroup: 'BurstZone',
    unityRole: 'finisher',
    frames: totalFrames,
    contacts: contacts.length > 0 ? contacts : [Math.round(totalFrames * 0.4)],
    cancel: totalFrames,
    recover: totalFrames,
    limbs: ['RH'],
    isLoop: false,
    notes: 'Baked 1:1 Burst Zone 60 FPS Dual-Fighter Montage Clip',
    keyframes: [],
  };
  return {
    clip,
    frames,
    effectiveTotalFrames: totalFrames,
    effectiveContacts: clip.contacts,
    effectiveCancel: totalFrames,
    effectiveRecover: totalFrames,
    contactReachM: 1.0,
    contactVelocityMps: 12.0,
  };
}

function equipHeadlessRig(rig: FighterRigInstance, weapon: RandomizerWeaponClass, mirror: boolean): void {
  rig.setSwordMode(weapon === 'sword', mirror ? 'L' : 'R');
  rig.setBowMode(weapon === 'bow', mirror ? 'R' : 'L');
  rig.setPistolsMode(weapon === 'pistols');
}

function toUnityLocalPos(v: THREE.Vector3): [number, number, number] {
  // Three.js (+X Left, +Y Up, +Z Forward) -> Unity (+X Right, +Y Up, +Z Forward)
  return [r4(-v.x), r4(v.y), r4(v.z)];
}

/**
 * Headlessly simulates and bakes a complete Burst Zone Matchup at exact 60 FPS:
 *  - 8 synchronized Hero & Rival montage clips (Intro, 4-Round ClashDuel, HeroWin+RivalKO, RivalWin+HeroKO)
 *  - Exact Unity Left-Handed stage choreography, orbit, FOV, ghost opacity, Shunpo warps & VFX/SFX cues!
 */
export function bakeBurstZoneMatchupForUnity(
  matchup: BurstZoneMatchupSpec,
  solvedTrackMap: Map<string, CombatSolvedTrack>,
  allClips: CombatClipSpec[],
  tuning: CombatTuningOptions,
): BakedBurstMatchupResult {
  const resolveTrack = (clipId: string, w: RandomizerWeaponClass): CombatSolvedTrack => {
    const direct = solvedTrackMap.get(clipId);
    if (direct) return direct;
    const fallback = resolveMatchupClip(allClips, clipId, w);
    return solvedTrackMap.get(fallback.id) ?? solvedTrackMap.values().next().value!;
  };

  // Build lightweight headless DOM-free rigs for exact procedural bone baking!
  const stagePivot = new THREE.Group();
  const actorGroupA = new THREE.Group();
  const actorGroupB = new THREE.Group();
  stagePivot.add(actorGroupA, actorGroupB);

  const heroRig = buildShonenFighterRig('ghost');
  const rivalRig = buildShonenFighterRig('ghost');
  actorGroupA.add(heroRig.root);
  actorGroupB.add(rivalRig.root);
  actorGroupA.rotation.set(0, 0, 0);
  actorGroupB.rotation.set(0, Math.PI, 0);

  equipHeadlessRig(heroRig, matchup.weaponA, tuning.mirror);
  equipHeadlessRig(rivalRig, matchup.weaponB, tuning.mirror);

  const tmpWorldA = new THREE.Vector3();
  const tmpWorldB = new THREE.Vector3();
  const tmpTargetA = new THREE.Vector3();
  const tmpTargetB = new THREE.Vector3();

  const applyProceduralStance = (
    rig: FighterRigInstance,
    weapon: RandomizerWeaponClass,
    stance: BurstFighterStance,
    targetWorld: THREE.Vector3,
    normT: number,
    impactPulse: number,
    sideSign: 1 | -1,
    timeSec: number,
  ) => {
    if (weapon === 'bow') {
      if (stance === 'bowShieldParry' || stance === 'bowMeleeBash') {
        const isBashActive = stance === 'bowMeleeBash' && normT >= 0.34 && normT <= 0.72;
        const parryTilt = Math.sin(timeSec * 4.5 + sideSign) * 0.4;
        rig.applyBowShieldParryPose(1.0, impactPulse, parryTilt, isBashActive, timeSec);
      } else {
        rig.applyProceduralAimTarget([targetWorld.x, targetWorld.y, targetWorld.z], 0.72, 'bow');
      }
    } else if (weapon === 'pistols') {
      if (stance === 'gunKataWeave') {
        rig.applyGunKataWeavePose(timeSec * 8.2 + (sideSign < 0 ? 1.7 : 0), 1.0, true);
      }
      rig.applyProceduralAimTarget([targetWorld.x, targetWorld.y, targetWorld.z], 0.72, 'pistols');
    }
  };

  const slug = matchup.id.replace(/[^a-zA-Z0-9_]/g, '_');
  const colorACss = hexNumToCss(matchup.colorAHex);
  const colorBCss = hexNumToCss(matchup.colorBHex);
  const dt = 1 / FPS;

  // ============================================================================
  // PHASE 1: INTRO CLASH (0.68s = 41 frames @ 60 FPS)
  // ============================================================================
  const introFramesCount = 41;
  const introHeroFrames: CombatSolvedFrame[] = [];
  const introRivalFrames: CombatSolvedFrame[] = [];
  const introSamples: UnityBurstTrajectorySample[] = [];
  const introEvents: UnityBurstCueEvent[] = [];
  const introTrackA = resolveTrack(matchup.introClipIds[0], matchup.weaponA);
  const introTrackB = resolveTrack(matchup.introClipIds[1], matchup.weaponB);
  const introStanceA = matchup.introStanceA ?? 'attack';
  const introStanceB = matchup.introStanceB ?? 'attack';

  let curOffA = new THREE.Vector3(0, 0, -matchup.engagementDistM * 0.75);
  let curOffB = new THREE.Vector3(0, 0, matchup.engagementDistM * 0.75);
  let curOrbitRad = 0;
  let introClashRecorded = false;

  for (let f = 0; f <= introFramesCount; f++) {
    const p = f / introFramesCount;
    const tSec = f * dt;
    const impactAnimNorm =
      p < 0.28 ? (p / 0.28) * 0.48 : p < 0.68 ? 0.48 : 0.48 + ((p - 0.68) / 0.32) * 0.16;
    const impactPulse = p >= 0.26 ? clamp(1 - (p - 0.26) * 1.6, 0.3, 1) : 0.2;
    const lungeIn = smoothstep(0, 0.28, p);
    const tAZ =
      introStanceA === 'bowShieldParry'
        ? -matchup.engagementDistM * 0.5
        : lerp(-matchup.engagementDistM * 0.85, -matchup.engagementDistM * 0.46, lungeIn);
    const tBZ =
      introStanceB === 'bowShieldParry'
        ? matchup.engagementDistM * 0.5
        : lerp(matchup.engagementDistM * 0.85, matchup.engagementDistM * 0.46, lungeIn);

    curOffA.lerp(tmpTargetA.set(0, 0, tAZ), 0.32);
    curOffB.lerp(tmpTargetB.set(0, 0, tBZ), 0.32);
    actorGroupA.position.copy(curOffA);
    actorGroupB.position.copy(curOffB);
    stagePivot.rotation.y = 0;

    const fA = sampleTrackFrame(introTrackA, impactAnimNorm);
    const fB = sampleTrackFrame(introTrackB, impactAnimNorm);
    heroRig.applySolvedFrame(fA, introTrackA.clip.limbs[0] ?? 'RH', false, p >= 0.26, true);
    rivalRig.applySolvedFrame(fB, introTrackB.clip.limbs[0] ?? 'RH', false, p >= 0.26, true);

    const halfGap = Math.max(0.45, Math.abs(curOffB.z - curOffA.z) * 0.44);
    heroRig.bones.Hips.position.z = clamp(heroRig.bones.Hips.position.z, -0.45, halfGap * 0.55);
    rivalRig.bones.Hips.position.z = clamp(rivalRig.bones.Hips.position.z, -0.45, halfGap * 0.55);

    stagePivot.updateMatrixWorld(true);
    actorGroupA.getWorldPosition(tmpWorldA);
    actorGroupB.getWorldPosition(tmpWorldB);
    tmpWorldA.y += 1.32;
    tmpWorldB.y += 1.32;

    applyProceduralStance(heroRig, matchup.weaponA, introStanceA, tmpWorldB, impactAnimNorm, impactPulse, 1, tSec);
    applyProceduralStance(rivalRig, matchup.weaponB, introStanceB, tmpWorldA, impactAnimNorm, impactPulse, -1, tSec);

    introHeroFrames.push(captureRigPoseFrame(heroRig, f, matchup.weaponA, tuning.mirror, fA, false));
    introRivalFrames.push(captureRigPoseFrame(rivalRig, f, matchup.weaponB, tuning.mirror, fB, false));

    if (!introClashRecorded && p >= 0.28) {
      introClashRecorded = true;
      introEvents.push({
        frame: f,
        type: 'burstEnter',
        side: 'both',
        clashType: matchup.introClashType,
        intensity: 1.0,
        colorHex: colorACss,
        localOffset: [0, r4(matchup.clashHeightM), 0],
        label: 'BURST ZONE INITIATED',
      });
      if (introStanceA === 'bowShieldParry' || introStanceB === 'bowShieldParry') {
        introEvents.push({
          frame: f,
          type: 'bowShieldFlare',
          side: introStanceA === 'bowShieldParry' ? 'hero' : 'rival',
          clashType: 'kiCatch',
          intensity: 1.0,
          colorHex: '#38bdf8',
          localOffset: [0, r4(matchup.clashHeightM), 0],
          label: 'Reishi Bow-Shield Guard',
        });
      }
    }

    if (f % 2 === 0 || f === introFramesCount) {
      introSamples.push({
        frame: f,
        orbitDeg: 0,
        heroPos: toUnityLocalPos(curOffA),
        rivalPos: toUnityLocalPos(curOffB),
        camFov: p < 0.28 ? 50 : p < 0.66 ? 37 : 48,
        ghostOpacity: p < 0.28 ? 0.72 : p > 0.68 ? 0.55 : 0.15,
        vortexSpeed: p >= 0.28 && p <= 0.66 ? 0.12 : 3.2,
        inHitstop: p >= 0.28 && p <= 0.66,
      });
    }
  }

  // ============================================================================
  // PHASE 2: 4-ROUND HYPERSPACE CLASH DUEL MONTAGE (Synced Frame-For-Frame @ 60 FPS!)
  // ============================================================================
  const duelHeroFrames: CombatSolvedFrame[] = [];
  const duelRivalFrames: CombatSolvedFrame[] = [];
  const duelSamples: UnityBurstTrajectorySample[] = [];
  const duelEvents: UnityBurstCueEvent[] = [];
  const duelContactFrames: number[] = [];

  let duelFrameCursor = 0;
  let globalDuelTime = 0;

  for (let rIdx = 0; rIdx < matchup.rounds.length; rIdx++) {
    const round = matchup.rounds[rIdx];
    const roundDurSec = 1.06 / clamp(round.speedMult, 1.0, 1.65);
    const roundFrameCount = Math.max(24, Math.round(roundDurSec * FPS));
    const trackA = resolveTrack(round.clipAId, matchup.weaponA);
    const trackB = resolveTrack(round.clipBId, matchup.weaponB);
    const stanceA = round.stanceA ?? 'attack';
    const stanceB = round.stanceB ?? 'attack';

    let entryDone = false;
    let projDone = false;
    let beat1Done = false;
    let beat2Done = false;

    for (let rf = 0; rf < roundFrameCount; rf++) {
      const rNorm = rf / Math.max(1, roundFrameCount - 1);
      const speedSample = evalBurstHyperspaceNorm(rNorm, round.clashAtNorm);
      const beat1Prox = clamp(1 - Math.abs(rNorm - 0.26) / 0.14, 0, 1);
      const beat2Prox = clamp(1 - Math.abs(rNorm - 0.68) / 0.14, 0, 1);
      const impactPulse = Math.max(beat1Prox, beat2Prox);

      const beat2OrbitSnapDeg = rNorm >= 0.56 ? (rIdx % 2 === 0 ? 22 : -22) : 0;
      const beat2StepX = rNorm >= 0.56 ? (rIdx % 2 === 0 ? 0.24 : -0.24) : 0;
      let tAX = round.offsetA[0] + beat2StepX;
      const tAY = round.offsetA[1];
      let tAZ = round.offsetA[2];
      let tBX = round.offsetB[0] - beat2StepX;
      const tBY = round.offsetB[1];
      let tBZ = round.offsetB[2];

      const postClashT = smoothstep(0.26, 0.56, rNorm);
      if (stanceA === 'bowMeleeBash') {
        tAZ += Math.sin(clamp(rNorm / 0.26, 0, 1) * Math.PI) * 0.16;
        tBZ += postClashT * 0.68;
      }
      if (stanceB === 'bowMeleeBash') {
        tBZ -= Math.sin(clamp(rNorm / 0.26, 0, 1) * Math.PI) * 0.16;
        tAZ -= postClashT * 0.68;
      }
      if (stanceA === 'gunKataWeave') {
        tAX += Math.sin(rNorm * Math.PI * 3.4) * 0.52;
        tAZ -= Math.sin(rNorm * Math.PI * 2.0) * 0.3;
      } else if (stanceA === 'rangedStrafe' || stanceA === 'hirenkyakuKite') {
        tAX += Math.sin(rNorm * Math.PI * 2.0) * 0.72;
      }
      if (stanceB === 'gunKataWeave') {
        tBX -= Math.sin(rNorm * Math.PI * 3.4) * 0.52;
        tBZ += Math.sin(rNorm * Math.PI * 2.0) * 0.3;
      } else if (stanceB === 'rangedStrafe' || stanceB === 'hirenkyakuKite') {
        tBX -= Math.sin(rNorm * Math.PI * 2.0) * 0.72;
      }

      const targetOrbitRad = THREE.MathUtils.degToRad((round.arenaOrbitDeg ?? 0) + beat2OrbitSnapDeg);
      let snappedNow = false;
      if (!entryDone && round.flashStepEntry && rNorm >= 0.02) {
        entryDone = true;
        snappedNow = true;
        duelEvents.push({
          frame: duelFrameCursor,
          type: 'shunpoWarp',
          side: 'both',
          clashType: round.clashType,
          intensity: 1.0,
          colorHex: colorACss,
          localOffset: [0, r4(Math.max(tAY, tBY) + 1.1), 0],
          label: `${round.label} · Shunpo Flash-Step`,
        });
      }

      const posLerp = snappedNow ? 0.88 : 0.38;
      curOrbitRad = lerp(curOrbitRad, targetOrbitRad, posLerp);
      curOffA.lerp(tmpTargetA.set(tAX, tAY, tAZ), posLerp);
      curOffB.lerp(tmpTargetB.set(tBX, tBY, tBZ), posLerp);

      stagePivot.rotation.y = curOrbitRad;
      actorGroupA.position.copy(curOffA);
      actorGroupB.position.copy(curOffB);

      const fA = sampleTrackFrame(trackA, speedSample.clipNorm);
      const fB = sampleTrackFrame(trackB, speedSample.clipNorm);
      heroRig.applySolvedFrame(fA, trackA.clip.limbs[0] ?? 'RH', false, speedSample.inHitstop, rIdx >= 1);
      rivalRig.applySolvedFrame(fB, trackB.clip.limbs[0] ?? 'RH', false, speedSample.inHitstop, rIdx >= 1);

      const halfGap = Math.max(0.45, Math.abs(curOffB.z - curOffA.z) * 0.44);
      heroRig.bones.Hips.position.z = clamp(heroRig.bones.Hips.position.z, -0.45, halfGap * 0.55);
      rivalRig.bones.Hips.position.z = clamp(rivalRig.bones.Hips.position.z, -0.45, halfGap * 0.55);

      stagePivot.updateMatrixWorld(true);
      actorGroupA.getWorldPosition(tmpWorldA);
      actorGroupB.getWorldPosition(tmpWorldB);
      tmpWorldA.y += 1.32;
      tmpWorldB.y += 1.32;

      applyProceduralStance(heroRig, matchup.weaponA, stanceA, tmpWorldB, speedSample.clipNorm, impactPulse, 1, globalDuelTime);
      applyProceduralStance(rivalRig, matchup.weaponB, stanceB, tmpWorldA, speedSample.clipNorm, impactPulse, -1, globalDuelTime);

      duelHeroFrames.push(captureRigPoseFrame(heroRig, duelFrameCursor, matchup.weaponA, tuning.mirror, fA, false));
      duelRivalFrames.push(captureRigPoseFrame(rivalRig, duelFrameCursor, matchup.weaponB, tuning.mirror, fB, false));

      if (!projDone && rNorm >= 0.12) {
        projDone = true;
        if (round.firesProjectileA) {
          duelEvents.push({
            frame: duelFrameCursor,
            type: 'projectileVolley',
            side: 'hero',
            clashType: round.clashType,
            intensity: 0.9,
            colorHex: colorACss,
            localOffset: toUnityLocalPos(curOffA),
            label: `${round.label} · Hero Volley`,
          });
        }
        if (round.firesProjectileB) {
          duelEvents.push({
            frame: duelFrameCursor,
            type: 'projectileVolley',
            side: 'rival',
            clashType: round.clashType,
            intensity: 0.9,
            colorHex: colorBCss,
            localOffset: toUnityLocalPos(curOffB),
            label: `${round.label} · Rival Volley`,
          });
        }
      }

      const emitBeatClash = (isSecond: boolean) => {
        duelContactFrames.push(duelFrameCursor);
        const midX = (curOffA.x + curOffB.x) * 0.5;
        const midY = (curOffA.y + curOffB.y) * 0.5 + matchup.clashHeightM + (isSecond ? 0.12 : 0);
        const midZ = (curOffA.z + curOffB.z) * 0.5;
        duelEvents.push({
          frame: duelFrameCursor,
          type: round.deflectsProjectile ? 'projectileDeflect' : 'clashImpact',
          side: round.deflectsProjectile === 'A' ? 'hero' : round.deflectsProjectile === 'B' ? 'rival' : 'both',
          clashType: round.clashType,
          intensity: isSecond ? 1.0 : 0.85,
          colorHex: isSecond ? colorBCss : colorACss,
          localOffset: [r4(-midX), r4(midY), r4(midZ)],
          label: `${round.label}${isSecond ? ' (Counter Beat)' : ''}`,
        });
        if (stanceA === 'bowShieldParry' || stanceA === 'bowMeleeBash' || stanceB === 'bowShieldParry' || stanceB === 'bowMeleeBash') {
          duelEvents.push({
            frame: duelFrameCursor,
            type: 'bowShieldFlare',
            side: stanceA === 'bowShieldParry' || stanceA === 'bowMeleeBash' ? 'hero' : 'rival',
            clashType: 'kiCatch',
            intensity: 1.0,
            colorHex: '#38bdf8',
            localOffset: [r4(-midX), r4(midY), r4(midZ)],
            label: 'Blut Vene Bow-Shield Impact',
          });
        }
      };

      if (!beat1Done && rNorm >= 0.25) {
        beat1Done = true;
        emitBeatClash(false);
      }
      if (!beat2Done && rNorm >= 0.67) {
        beat2Done = true;
        emitBeatClash(true);
      }

      if (duelFrameCursor % 2 === 0 || (rIdx === matchup.rounds.length - 1 && rf === roundFrameCount - 1)) {
        const desiredFov = speedSample.inHitstop
          ? 37.5
          : lerp(47, 53.5, clamp(speedSample.flurryIntensity - 0.4, 0, 1));
        const vortexSpeed = speedSample.inHitstop ? 0.65 : 3.4 + speedSample.flurryIntensity * 1.4;
        const ghostOp = speedSample.inHitstop ? 0.28 : clamp(0.68 * speedSample.flurryIntensity, 0.45, 1.0);
        duelSamples.push({
          frame: duelFrameCursor,
          orbitDeg: r4(-THREE.MathUtils.radToDeg(curOrbitRad)),
          heroPos: toUnityLocalPos(curOffA),
          rivalPos: toUnityLocalPos(curOffB),
          camFov: r4(desiredFov),
          ghostOpacity: r4(ghostOp),
          vortexSpeed: r4(vortexSpeed),
          inHitstop: speedSample.inHitstop,
        });
      }

      duelFrameCursor++;
      globalDuelTime += dt;
    }
  }

  // ============================================================================
  // PHASE 3 & 4: BOTH VICTORY BRANCHES (Hero Wins + Rival KO, AND Rival Wins + Hero KO!)
  // ============================================================================
  const bakeVictoryBranch = (heroWon: boolean) => {
    const finSpec = heroWon ? matchup.finisherA : matchup.finisherB;
    const winWeapon = heroWon ? matchup.weaponA : matchup.weaponB;
    const loseWeapon = heroWon ? matchup.weaponB : matchup.weaponA;
    const isBowVsMeleeWin = winWeapon === 'bow' && (loseWeapon === 'sword' || loseWeapon === 'h2h');
    const winDist = finSpec.winnerStrikeDistM;
    const finFrames = 129; // 2.15s @ 60 FPS
    const holdFrames = 36; // 0.60s exhausted KO rest hold @ 60 FPS
    const totalFrames = finFrames + holdFrames;

    const winTrack = resolveTrack(finSpec.clipId, winWeapon);
    const guardTrack = resolveTrack('special_guard', 'bow');
    const loseBaseTrack = resolveTrack(heroWon ? matchup.introClipIds[1] : matchup.introClipIds[0], loseWeapon);

    const heroFrames: CombatSolvedFrame[] = [];
    const rivalFrames: CombatSolvedFrame[] = [];
    const samples: UnityBurstTrajectorySample[] = [];
    const events: UnityBurstCueEvent[] = [];
    const contacts: number[] = [];

    const bOffA = new THREE.Vector3(0, 0, -matchup.engagementDistM * 0.48);
    const bOffB = new THREE.Vector3(0, 0, matchup.engagementDistM * 0.48);
    let repulseFired = false;
    let impactFired = false;
    let groundSlamFired = false;

    for (let f = 0; f <= totalFrames; f++) {
      const tSec = f * dt;
      const inHold = f > finFrames;
      const fNorm = clamp(f / finFrames, 0, 1);

      let tAZ = 0;
      let tAY = 0;
      let tBZ = 0;
      let tBY = 0;
      let desiredFov = 41;
      let ghostOp = 0;
      let vortexSpeed = 0.4;
      let inHitstop = false;

      if (inHold) {
        const restDist = finSpec.loserReaction === 'shatterKneel' ? 2.15 : 3.25;
        if (heroWon) {
          tAZ = -0.35;
          tBZ = restDist;
        } else {
          tBZ = 0.35;
          tAZ = -restDist;
        }
        bOffA.lerp(tmpTargetA.set(0, 0, tAZ), 0.25);
        bOffB.lerp(tmpTargetB.set(0, 0, tBZ), 0.25);
        actorGroupA.position.copy(bOffA);
        actorGroupB.position.copy(bOffB);
        stagePivot.rotation.y = 0;

        const wFrame = sampleTrackFrame(winTrack, 0.98);
        const lBase = sampleTrackFrame(loseBaseTrack, 0.28);
        if (heroWon) {
          heroRig.applySolvedFrame(wFrame, winTrack.clip.limbs[0] ?? 'RH', false, false, true);
          rivalRig.applySolvedFrame(lBase, 'RH', false, false, false);
          rivalRig.applyDefeatReactionPose(finSpec.loserReaction, 1.0, tSec);
        } else {
          rivalRig.applySolvedFrame(wFrame, winTrack.clip.limbs[0] ?? 'RH', false, false, true);
          heroRig.applySolvedFrame(lBase, 'RH', false, false, false);
          heroRig.applyDefeatReactionPose(finSpec.loserReaction, 1.0, tSec);
        }

        heroFrames.push(captureRigPoseFrame(heroRig, f, matchup.weaponA, tuning.mirror, heroWon ? wFrame : lBase, !heroWon));
        rivalFrames.push(captureRigPoseFrame(rivalRig, f, matchup.weaponB, tuning.mirror, heroWon ? lBase : wFrame, heroWon));
      } else if (isBowVsMeleeWin && fNorm < 0.22) {
        const repNorm = clamp(fNorm / 0.22, 0, 1);
        desiredFov = lerp(39, 51, repNorm);
        ghostOp = 0.8;
        vortexSpeed = 3.8;

        if (heroWon) {
          tAZ = lerp(-0.78, -winDist * 0.56, smoothstep(0.4, 1, repNorm));
          tBZ = lerp(0.75, 1.5, repNorm);
        } else {
          tBZ = lerp(0.78, winDist * 0.56, smoothstep(0.4, 1, repNorm));
          tAZ = lerp(-0.75, -1.5, repNorm);
        }
        bOffA.lerp(tmpTargetA.set(0, 0, tAZ), 0.35);
        bOffB.lerp(tmpTargetB.set(0, 0, tBZ), 0.35);
        actorGroupA.position.copy(bOffA);
        actorGroupB.position.copy(bOffB);
        stagePivot.rotation.y = 0;

        const gFrame = sampleTrackFrame(guardTrack, repNorm);
        const lBase = sampleTrackFrame(loseBaseTrack, 0.28);
        if (heroWon) {
          heroRig.applySolvedFrame(gFrame, 'RH', false, true, true);
          heroRig.applyBowShieldParryPose(1.0, 1.0, 0, true, tSec);
          rivalRig.applySolvedFrame(lBase, 'RH', false, false, false);
          rivalRig.applyDefeatReactionPose(finSpec.loserReaction, -1 + repNorm * 0.7, tSec);
        } else {
          rivalRig.applySolvedFrame(gFrame, 'RH', false, true, true);
          rivalRig.applyBowShieldParryPose(1.0, 1.0, 0, true, tSec);
          heroRig.applySolvedFrame(lBase, 'RH', false, false, false);
          heroRig.applyDefeatReactionPose(finSpec.loserReaction, -1 + repNorm * 0.7, tSec);
        }

        if (!repulseFired && fNorm >= 0.08) {
          repulseFired = true;
          events.push({
            frame: f,
            type: 'bowShieldFlare',
            side: heroWon ? 'hero' : 'rival',
            clashType: 'kiCatch',
            intensity: 1.0,
            colorHex: '#38bdf8',
            localOffset: [0, 1.3, 0],
            label: 'Blut Vene Shield Repulse',
          });
          events.push({
            frame: f,
            type: 'shunpoWarp',
            side: heroWon ? 'hero' : 'rival',
            clashType: 'kiCatch',
            intensity: 1.0,
            colorHex: heroWon ? colorACss : colorBCss,
            localOffset: toUnityLocalPos(heroWon ? bOffA : bOffB),
            label: 'Hirenkyaku Sovereign Blink',
          });
        }

        heroFrames.push(captureRigPoseFrame(heroRig, f, matchup.weaponA, tuning.mirror, heroWon ? gFrame : lBase, !heroWon));
        rivalFrames.push(captureRigPoseFrame(rivalRig, f, matchup.weaponB, tuning.mirror, heroWon ? lBase : gFrame, heroWon));
      } else {
        const clipNorm = isBowVsMeleeWin ? clamp((fNorm - 0.22) / 0.78, 0, 1) : fNorm;
        const impactNorm = isBowVsMeleeWin ? 0.46 : 0.32;
        inHitstop = fNorm >= impactNorm && fNorm <= impactNorm + 0.075;
        desiredFov = inHitstop ? 35.5 : fNorm < impactNorm ? 51 : 42;
        ghostOp = fNorm < impactNorm + 0.14 ? 0.75 : clamp(1 - (fNorm - impactNorm - 0.14) * 3.0, 0, 0.5);
        vortexSpeed = fNorm < 0.45 ? 3.8 : 0.65;

        const reactT = fNorm < impactNorm ? -1 + fNorm / Math.max(0.05, impactNorm) : smoothstep(impactNorm, 0.96, fNorm);
        let loserPushDist = 0;
        let loserLiftY = 0;

        if (reactT >= 0) {
          if (finSpec.loserReaction === 'knockbackSpin') {
            const flightT = clamp(reactT / 0.58, 0, 1);
            const skidT = smoothstep(0.58, 0.86, reactT);
            loserPushDist = flightT * 2.45 + skidT * 0.72;
            loserLiftY = reactT < 0.58 ? Math.sin(flightT * Math.PI) * 1.15 : 0;
            if (!groundSlamFired && reactT >= 0.58) {
              groundSlamFired = true;
              events.push({
                frame: f,
                type: 'groundSlamKO',
                side: heroWon ? 'rival' : 'hero',
                clashType: 'fistClash',
                intensity: 0.9,
                colorHex: heroWon ? colorACss : colorBCss,
                localOffset: [0, 0.06, r4(heroWon ? winDist * 0.52 + loserPushDist : -winDist * 0.52 - loserPushDist)],
                label: 'KO Ground Skid Impact',
              });
            }
          } else if (finSpec.loserReaction === 'skyLaunchDrop') {
            const skyT = clamp(reactT / 0.62, 0, 1);
            loserPushDist = smoothstep(0, 0.72, reactT) * 2.25;
            loserLiftY = reactT < 0.62 ? Math.sin(skyT * Math.PI) * 3.05 : 0;
            if (!groundSlamFired && reactT >= 0.62) {
              groundSlamFired = true;
              events.push({
                frame: f,
                type: 'groundSlamKO',
                side: heroWon ? 'rival' : 'hero',
                clashType: 'fistClash',
                intensity: 1.0,
                colorHex: heroWon ? colorACss : colorBCss,
                localOffset: [0, 0.06, r4(heroWon ? winDist * 0.52 + loserPushDist : -winDist * 0.52 - loserPushDist)],
                label: 'Meteor Crater Floor Slam',
              });
            }
          } else {
            loserPushDist = smoothstep(0, 0.42, reactT) * 1.38;
            loserLiftY = 0;
            if (!groundSlamFired && reactT >= 0.52) {
              groundSlamFired = true;
              events.push({
                frame: f,
                type: 'groundSlamKO',
                side: heroWon ? 'rival' : 'hero',
                clashType: 'bladeLock',
                intensity: 0.65,
                colorHex: heroWon ? colorACss : colorBCss,
                localOffset: [0, 0.05, r4(heroWon ? winDist * 0.52 + loserPushDist : -winDist * 0.52 - loserPushDist)],
                label: 'Shattered Knee Collapse',
              });
            }
          }
        }

        if (heroWon) {
          tAZ = -winDist * 0.48;
          tAY = 0;
          tBZ = winDist * 0.52 + loserPushDist;
          tBY = loserLiftY;
        } else {
          tBZ = winDist * 0.48;
          tBY = 0;
          tAZ = -winDist * 0.52 - loserPushDist;
          tAY = loserLiftY;
        }

        bOffA.lerp(tmpTargetA.set(0, tAY, tAZ), 0.35);
        bOffB.lerp(tmpTargetB.set(0, tBY, tBZ), 0.35);
        actorGroupA.position.copy(bOffA);
        actorGroupB.position.copy(bOffB);
        stagePivot.rotation.y = 0;

        if (!impactFired && fNorm >= impactNorm) {
          impactFired = true;
          contacts.push(f);
          events.push({
            frame: f,
            type: 'finisherImpact',
            side: heroWon ? 'hero' : 'rival',
            clashType: matchup.introClashType,
            intensity: 1.0,
            colorHex: heroWon ? colorACss : colorBCss,
            localOffset: toUnityLocalPos(heroWon ? bOffB : bOffA),
            label: finSpec.title,
          });
          if (winWeapon === 'bow' || winWeapon === 'pistols') {
            events.push({
              frame: Math.max(0, f - 4),
              type: 'projectileVolley',
              side: heroWon ? 'hero' : 'rival',
              clashType: 'projectileClash',
              intensity: 1.0,
              colorHex: heroWon ? colorACss : colorBCss,
              localOffset: toUnityLocalPos(heroWon ? bOffA : bOffB),
              label: `${finSpec.title} Finisher Barrage`,
            });
          }
        }

        const wFrame = sampleTrackFrame(winTrack, clipNorm);
        const lBase = sampleTrackFrame(loseBaseTrack, 0.28);
        if (heroWon) {
          heroRig.applySolvedFrame(wFrame, winTrack.clip.limbs[0] ?? 'RH', false, clipNorm >= 0.26 && clipNorm <= 0.62, true);
          rivalRig.applySolvedFrame(lBase, 'RH', false, false, false);
          rivalRig.applyDefeatReactionPose(finSpec.loserReaction, reactT, tSec);
        } else {
          rivalRig.applySolvedFrame(wFrame, winTrack.clip.limbs[0] ?? 'RH', false, clipNorm >= 0.26 && clipNorm <= 0.62, true);
          heroRig.applySolvedFrame(lBase, 'RH', false, false, false);
          heroRig.applyDefeatReactionPose(finSpec.loserReaction, reactT, tSec);
        }

        stagePivot.updateMatrixWorld(true);
        actorGroupA.getWorldPosition(tmpWorldA);
        actorGroupB.getWorldPosition(tmpWorldB);
        tmpWorldA.y += 1.32;
        tmpWorldB.y += 1.32;

        if (heroWon) {
          applyProceduralStance(heroRig, matchup.weaponA, 'attack', tmpWorldB, clipNorm, 0.8, 1, tSec);
        } else {
          applyProceduralStance(rivalRig, matchup.weaponB, 'attack', tmpWorldA, clipNorm, 0.8, -1, tSec);
        }

        heroFrames.push(captureRigPoseFrame(heroRig, f, matchup.weaponA, tuning.mirror, heroWon ? wFrame : lBase, !heroWon));
        rivalFrames.push(captureRigPoseFrame(rivalRig, f, matchup.weaponB, tuning.mirror, heroWon ? lBase : wFrame, heroWon));
      }

      if (f % 2 === 0 || f === totalFrames) {
        samples.push({
          frame: f,
          orbitDeg: 0,
          heroPos: toUnityLocalPos(bOffA),
          rivalPos: toUnityLocalPos(bOffB),
          camFov: r4(desiredFov),
          ghostOpacity: r4(ghostOp),
          vortexSpeed: r4(vortexSpeed),
          inHitstop,
        });
      }
    }

    const heroClipName = heroWon ? `BZ_${slug}_Hero_WinFinisher` : `BZ_${slug}_Hero_DefeatedKO`;
    const rivalClipName = heroWon ? `BZ_${slug}_Rival_DefeatedKO` : `BZ_${slug}_Rival_WinFinisher`;

    return {
      heroTrack: makeSyntheticTrack(heroClipName, `${matchup.title} (${heroWon ? 'Hero Finisher' : 'Hero KO'})`, matchup.weaponA, heroFrames, contacts),
      rivalTrack: makeSyntheticTrack(rivalClipName, `${matchup.title} (${heroWon ? 'Rival KO' : 'Rival Finisher'})`, matchup.weaponB, rivalFrames, contacts),
      timeline: {
        phaseName: heroWon ? 'heroWinBranch' : 'rivalWinBranch',
        totalFrames,
        heroClipName,
        rivalClipName,
        samples,
        events,
      } satisfies UnityBurstPhaseTimeline,
    };
  };

  const heroWin = bakeVictoryBranch(true);
  const rivalWin = bakeVictoryBranch(false);

  // Dispose temporary headless rigs
  heroRig.dispose();
  rivalRig.dispose();

  const introHeroName = `BZ_${slug}_Hero_Intro`;
  const introRivalName = `BZ_${slug}_Rival_Intro`;
  const duelHeroName = `BZ_${slug}_Hero_ClashDuel`;
  const duelRivalName = `BZ_${slug}_Rival_ClashDuel`;

  const tracks: CombatSolvedTrack[] = [
    makeSyntheticTrack(introHeroName, `${matchup.title} — Hero Intro`, matchup.weaponA, introHeroFrames, [11]),
    makeSyntheticTrack(introRivalName, `${matchup.title} — Rival Intro`, matchup.weaponB, introRivalFrames, [11]),
    makeSyntheticTrack(duelHeroName, `${matchup.title} — Hero 4-Round Clash`, matchup.weaponA, duelHeroFrames, duelContactFrames),
    makeSyntheticTrack(duelRivalName, `${matchup.title} — Rival 4-Round Clash`, matchup.weaponB, duelRivalFrames, duelContactFrames),
    heroWin.heroTrack,
    heroWin.rivalTrack,
    rivalWin.heroTrack,
    rivalWin.rivalTrack,
  ];

  const choreography: UnityBurstChoreographyJSON = {
    formatVersion: 1,
    matchupId: matchup.id,
    title: matchup.title,
    subtitle: matchup.subtitle,
    fps: FPS,
    mirror: tuning.mirror,
    weaponA: matchup.weaponA,
    weaponB: matchup.weaponB,
    colorAHex: colorACss,
    colorBHex: colorBCss,
    engagementDistM: matchup.engagementDistM,
    clashHeightM: matchup.clashHeightM,
    heroFinisherTitle: matchup.finisherA.title,
    heroFinisherTagline: matchup.finisherA.tagline,
    heroLoserReaction: matchup.finisherA.loserReaction,
    rivalFinisherTitle: matchup.finisherB.title,
    rivalFinisherTagline: matchup.finisherB.tagline,
    rivalLoserReaction: matchup.finisherB.loserReaction,
    intro: {
      phaseName: 'intro',
      totalFrames: introFramesCount,
      heroClipName: introHeroName,
      rivalClipName: introRivalName,
      samples: introSamples,
      events: introEvents,
    },
    clashDuel: {
      phaseName: 'clashDuel',
      totalFrames: Math.max(1, duelHeroFrames.length - 1),
      heroClipName: duelHeroName,
      rivalClipName: duelRivalName,
      samples: duelSamples,
      events: duelEvents,
    },
    heroWinBranch: heroWin.timeline,
    rivalWinBranch: rivalWin.timeline,
  };

  return { matchup, tracks, choreography };
}

/**
 * Bakes the 3 standalone reusable Shonen Skeletal Knockout clips so the user can also
 * trigger them anywhere in their Unity game outside of Burst Zone!
 */
function bakeStandaloneKnockoutTracks(
  solvedTrackMap: Map<string, CombatSolvedTrack>,
  tuning: CombatTuningOptions,
): CombatSolvedTrack[] {
  const rig = buildShonenFighterRig('ghost');
  const baseTrack = solvedTrackMap.values().next().value!;
  const baseFrame = baseTrack.frames[0];
  const reactions: Array<{
    type: 'knockbackSpin' | 'skyLaunchDrop' | 'shatterKneel';
    clipName: string;
    title: string;
  }> = [
    { type: 'knockbackSpin', clipName: 'BZ_KO_KnockbackSpin', title: 'KO — Gut-Fold Blowback & Skid' },
    { type: 'skyLaunchDrop', clipName: 'BZ_KO_SkyLaunchDrop', title: 'KO — Sky-Launch 360 Tumble & Crater Slam' },
    { type: 'shatterKneel', clipName: 'BZ_KO_ShatterKneel', title: 'KO — Guard-Break Stagger & Knee Collapse' },
  ];

  const out: CombatSolvedTrack[] = [];
  const totalFrames = 108; // 1.8s @ 60 FPS
  for (const r of reactions) {
    const frames: CombatSolvedFrame[] = [];
    for (let f = 0; f <= totalFrames; f++) {
      const p = clamp(f / 84, 0, 1);
      rig.applySolvedFrame(baseFrame, 'RH', false, false, false);
      rig.applyDefeatReactionPose(r.type, p, f / FPS);
      frames.push(captureRigPoseFrame(rig, f, 'h2h', tuning.mirror, baseFrame, true));
    }
    out.push(makeSyntheticTrack(r.clipName, r.title, 'h2h', frames, [0, 52]));
  }
  rig.dispose();
  return out;
}

// ============================================================================
// UNITY 6 DROP-IN C# SCRIPTS (ZERO EXTERNAL DEPENDENCIES!)
// ============================================================================

function generateBurstZoneUnityImporterCs(): string {
  return `// ============================================================================
// CourtRig — Burst Zone 1:1 Unity 6 Humanoid Auto-Importer
//
// Install Path:
//   Assets/Animations/HandToHand/ShonenStudio/BurstZone/Editor/ShonenBurstZoneUnityImporter.cs
//
// Scope Guarantee:
//   Acts ONLY on FBX files inside Assets/Animations/HandToHand/ShonenStudio/BurstZone/.
// ============================================================================
#if UNITY_EDITOR
using System;
using System.IO;
using UnityEditor;
using UnityEngine;

namespace ShonenCombatStudio.BurstZone.Editor
{
    public sealed class ShonenBurstZoneUnityImporter : AssetPostprocessor
    {
        private const string TargetPrefix = "Assets/Animations/HandToHand/ShonenStudio/BurstZone/";

        private bool IsTargetFbx()
        {
            if (string.IsNullOrEmpty(assetPath)) return false;
            string norm = assetPath.Replace('\\\\', '/');
            return norm.StartsWith(TargetPrefix, StringComparison.OrdinalIgnoreCase)
                && norm.EndsWith(".fbx", StringComparison.OrdinalIgnoreCase);
        }

        private void OnPreprocessModel()
        {
            if (!IsTargetFbx()) return;
            var importer = assetImporter as ModelImporter;
            if (importer == null) return;

            importer.animationType = ModelImporterAnimationType.Human;
            importer.avatarSetup = ModelImporterAvatarSetup.CreateFromThisModel;
            importer.autoGenerateAvatarMappingIfUnspecified = true;

            HumanDescription hd = importer.humanDescription;
            hd.hasTranslationDoF = true;
            importer.humanDescription = hd;

            importer.materialImportMode = ModelImporterMaterialImportMode.None;
            importer.importCameras = false;
            importer.importLights = false;
            importer.importBlendShapes = false;
            importer.importVisibility = false;
        }

        private void OnPreprocessAnimation()
        {
            if (!IsTargetFbx()) return;
            var importer = assetImporter as ModelImporter;
            if (importer == null) return;

            // Extra-tight tolerance so Hero & Rival clash contacts stay 1:1 frame-locked!
            importer.animationCompression = ModelImporterAnimationCompression.Optimal;
            importer.animationRotationError = 0.2f;
            importer.animationPositionError = 0.2f;
            importer.resampleCurves = true;

            string stem = Path.GetFileNameWithoutExtension(assetPath);
            ModelImporterClipAnimation[] clips = importer.clipAnimations;
            if (clips == null || clips.Length == 0) clips = importer.defaultClipAnimations;
            if (clips == null || clips.Length == 0) return;

            for (int i = 0; i < clips.Length; i++)
            {
                var c = clips[i];
                c.name = clips.Length == 1 ? stem : c.name;
                c.loopTime = false;
                c.loopPose = false;
                c.cycleOffset = 0f;

                // ShonenBurstZoneDirector owns world-space stage positions & Shunpo snaps
                c.lockRootRotation = true;
                c.lockRootHeightY = true;
                c.lockRootPositionXZ = true;
                c.keepOriginalOrientation = true;
                c.keepOriginalPositionY = true;
                c.keepOriginalPositionXZ = true;
                c.events = Array.Empty<AnimationEvent>();
                clips[i] = c;
            }
            importer.clipAnimations = clips;
        }
    }
}
#endif
`;
}

function generateBurstZoneDirectorCs(): string {
  return `// ============================================================================
// CourtRig — Shonen Burst Zone 1:1 Dual-Fighter Unity 6 Director
//
// Install Path:
//   Assets/Animations/HandToHand/ShonenStudio/BurstZone/Runtime/ShonenBurstZoneDirector.cs
//
// Zero External Dependencies:
//   Uses Unity's built-in Playables API (AnimationClipPlayable) so you do NOT need
//   to build an AnimatorController state machine! Drop onto an empty GameObject,
//   assign Hero Animator, Rival Animator, Camera, Choreography JSON, and the 8 clips,
//   then call StartBurstZone() (or enable playOnStart to preview immediately!).
// ============================================================================
using System;
using UnityEngine;
using UnityEngine.Animations;
using UnityEngine.Events;
using UnityEngine.Playables;

namespace ShonenCombatStudio.BurstZone.Runtime
{
    [Serializable]
    public struct BurstTrajectorySampleData
    {
        public int frame;
        public float orbitDeg;
        public float[] heroPos;
        public float[] rivalPos;
        public float camFov;
        public float ghostOpacity;
        public float vortexSpeed;
        public bool inHitstop;
    }

    [Serializable]
    public struct BurstCueEventData
    {
        public int frame;
        public string type;       // burstEnter | shunpoWarp | clashImpact | projectileVolley | projectileDeflect | bowShieldFlare | finisherImpact | groundSlamKO
        public string side;       // hero | rival | both
        public string clashType;
        public float intensity;
        public string colorHex;
        public float[] localOffset;
        public string label;
    }

    [Serializable]
    public sealed class BurstPhaseTimelineData
    {
        public string phaseName;
        public int totalFrames;
        public string heroClipName;
        public string rivalClipName;
        public BurstTrajectorySampleData[] samples;
        public BurstCueEventData[] events;
    }

    [Serializable]
    public sealed class BurstChoreographyData
    {
        public int formatVersion;
        public string matchupId;
        public string title;
        public string subtitle;
        public int fps;
        public bool mirror;
        public string weaponA;
        public string weaponB;
        public string colorAHex;
        public string colorBHex;
        public float engagementDistM;
        public float clashHeightM;
        public string heroFinisherTitle;
        public string heroFinisherTagline;
        public string rivalFinisherTitle;
        public string rivalFinisherTagline;
        public BurstPhaseTimelineData intro;
        public BurstPhaseTimelineData clashDuel;
        public BurstPhaseTimelineData heroWinBranch;
        public BurstPhaseTimelineData rivalWinBranch;
    }

    [Serializable] public sealed class BurstCueUnityEvent : UnityEvent<BurstCueEventData, Vector3> { }
    [Serializable] public sealed class BurstTugUnityEvent : UnityEvent<float> { }
    [Serializable] public sealed class BurstFinishUnityEvent : UnityEvent<bool> { }

    public enum BurstDirectorMode
    {
        PlayableQTE,
        AutoShowcaseHeroWins,
        AutoShowcaseRivalWins
    }

    public sealed class ShonenBurstZoneDirector : MonoBehaviour
    {
        [Header("Fighters & Camera")]
        public Animator heroAnimator;
        public Animator rivalAnimator;
        public Camera duelCamera;
        public bool takeOverCamera = true;
        public float stageScale = 1.0f;

        [Header("Choreography Data & Synced Clips (Drop Exported Assets Here)")]
        public TextAsset choreographyJson;
        public AnimationClip heroIntroClip;
        public AnimationClip rivalIntroClip;
        public AnimationClip heroClashDuelClip;
        public AnimationClip rivalClashDuelClip;
        public AnimationClip heroWinFinisherClip;
        public AnimationClip rivalDefeatedKOClip;
        public AnimationClip rivalWinFinisherClip;
        public AnimationClip heroDefeatedKOClip;

        [Header("Optional Built-In 1:1 Look & Feel Helpers")]
        public ShonenAfterimageGhostPool heroGhostPool;
        public ShonenAfterimageGhostPool rivalGhostPool;
        public ShonenHyperspaceVortexFX hyperspaceFX;

        [Header("QTE & Playback Settings")]
        public BurstDirectorMode mode = BurstDirectorMode.PlayableQTE;
        public bool playOnStart = true;
        [Range(0.25f, 1.5f)] public float playbackSpeed = 1.0f;
        public float playerMashPower = 12.0f;
        public float rivalPushPerSecond = 26.0f;
        public KeyCode[] mashKeys = new[] { KeyCode.Space, KeyCode.J, KeyCode.K };

        [Header("Events (Wire Your Game's Audio, VFX Graph, Hitboxes & UI Here)")]
        public BurstCueUnityEvent onCueTriggered = new BurstCueUnityEvent();
        public BurstTugUnityEvent onTugGaugeChanged = new BurstTugUnityEvent();
        public BurstFinishUnityEvent onBurstZoneFinished = new BurstFinishUnityEvent();

        public float TugGauge { get; private set; } // -100 (Rival) .. +100 (Hero)
        public bool IsPlaying { get; private set; }

        private enum Phase { Idle, Intro, ClashDuel, Finisher }
        private Phase _phase = Phase.Idle;
        private BurstChoreographyData _data;
        private BurstPhaseTimelineData _activeTimeline;
        private float _phaseFrame;
        private int _nextEventIdx;
        private bool _heroWon;

        private Vector3 _duelCenter;
        private Quaternion _duelBaseRot;
        private Color _colorA = new Color(0.98f, 0.45f, 0.09f);
        private Color _colorB = new Color(0.96f, 0.25f, 0.37f);

        private PlayableGraph _heroGraph;
        private PlayableGraph _rivalGraph;
        private AnimationClipPlayable _heroPlayable;
        private AnimationClipPlayable _rivalPlayable;

        private float _savedCamFov = 45f;
        private Vector3 _savedCamPos;
        private Quaternion _savedCamRot;
        private float _shakeIntensity;
        private float _ghostTimer;

        private void Start()
        {
            if (duelCamera == null) duelCamera = Camera.main;
            if (playOnStart && choreographyJson != null && heroAnimator != null && rivalAnimator != null)
            {
                StartBurstZone();
            }
        }

        private void OnDestroy()
        {
            DestroyPlayables();
        }

        /// <summary>
        /// Triggers the 1:1 Dual-Fighter Burst Zone montage anchored cleanly between Hero and Rival!
        /// </summary>
        public void StartBurstZone()
        {
            if (choreographyJson == null || heroAnimator == null || rivalAnimator == null)
            {
                Debug.LogWarning("[ShonenBurstZoneDirector] Assign choreographyJson, heroAnimator, and rivalAnimator first.");
                return;
            }

            _data = JsonUtility.FromJson<BurstChoreographyData>(choreographyJson.text);
            ColorUtility.TryParseHtmlString(_data.colorAHex, out _colorA);
            ColorUtility.TryParseHtmlString(_data.colorBHex, out _colorB);

            // Anchor duel stage cleanly at the midpoint between Hero and Rival on the ground plane
            Vector3 pA = heroAnimator.transform.position;
            Vector3 pB = rivalAnimator.transform.position;
            float groundY = Mathf.Min(pA.y, pB.y);
            _duelCenter = new Vector3((pA.x + pB.x) * 0.5f, groundY, (pA.z + pB.z) * 0.5f);

            Vector3 axis = pB - pA;
            axis.y = 0f;
            _duelBaseRot = axis.sqrMagnitude > 0.001f
                ? Quaternion.LookRotation(axis.normalized, Vector3.up)
                : heroAnimator.transform.rotation;

            if (duelCamera != null && takeOverCamera)
            {
                _savedCamFov = duelCamera.fieldOfView;
                _savedCamPos = duelCamera.transform.position;
                _savedCamRot = duelCamera.transform.rotation;
            }

            TugGauge = 0f;
            _shakeIntensity = 0f;
            IsPlaying = true;

            if (hyperspaceFX != null)
            {
                hyperspaceFX.Activate(_duelCenter, _duelBaseRot, _colorA, _colorB);
            }

            EnterPhase(Phase.Intro, _data.intro, heroIntroClip, rivalIntroClip);
        }

        /// <summary>
        /// Call from your input system (or let built-in mashKeys handle it) during the QTE clash!
        /// </summary>
        public void RegisterPlayerMash()
        {
            if (!IsPlaying || _phase != Phase.ClashDuel || mode != BurstDirectorMode.PlayableQTE) return;
            TugGauge = Mathf.Clamp(TugGauge + playerMashPower, -100f, 100f);
            _shakeIntensity = Mathf.Max(_shakeIntensity, 0.14f);
            onTugGaugeChanged?.Invoke(TugGauge);
            if (hyperspaceFX != null)
            {
                Vector3 mid = (heroAnimator.transform.position + rivalAnimator.transform.position) * 0.5f
                    + Vector3.up * _data.clashHeightM;
                hyperspaceFX.TriggerClashBurst(mid, _colorA, _colorB, false);
            }
        }

        private void Update()
        {
            if (!IsPlaying || _data == null || _activeTimeline == null) return;

            // Built-in QTE input polling
            if (_phase == Phase.ClashDuel && mode == BurstDirectorMode.PlayableQTE)
            {
                for (int i = 0; i < mashKeys.Length; i++)
                {
                    if (Input.GetKeyDown(mashKeys[i])) RegisterPlayerMash();
                }
                TugGauge = Mathf.Clamp(TugGauge - rivalPushPerSecond * Time.deltaTime, -100f, 100f);
                onTugGaugeChanged?.Invoke(TugGauge);
            }

            float fps = Mathf.Max(1f, _data.fps);
            _phaseFrame += Time.deltaTime * fps * playbackSpeed;

            // Sync both Playables to the EXACT same frame clock (zero drift between Hero & Rival!)
            float clampedTime = Mathf.Clamp(_phaseFrame, 0f, _activeTimeline.totalFrames) / fps;
            if (_heroPlayable.IsValid()) _heroPlayable.SetTime(clampedTime);
            if (_rivalPlayable.IsValid()) _rivalPlayable.SetTime(clampedTime);
            if (_heroGraph.IsValid()) _heroGraph.Evaluate(0f);
            if (_rivalGraph.IsValid()) _rivalGraph.Evaluate(0f);

            // Evaluate interpolated stage trajectory, arena orbit, FOV, and ghosts
            BurstTrajectorySampleData s = SampleTrajectory(_activeTimeline, _phaseFrame);
            Quaternion stageRot = _duelBaseRot * Quaternion.Euler(0f, s.orbitDeg, 0f);
            float tugPushZ = _phase == Phase.ClashDuel ? (TugGauge / 100f) * 0.44f : 0f;

            Vector3 heroLocal = new Vector3(s.heroPos[0], s.heroPos[1], s.heroPos[2] + tugPushZ) * stageScale;
            Vector3 rivalLocal = new Vector3(s.rivalPos[0], s.rivalPos[1], s.rivalPos[2] + tugPushZ) * stageScale;

            heroAnimator.transform.SetPositionAndRotation(
                _duelCenter + stageRot * heroLocal,
                stageRot
            );
            rivalAnimator.transform.SetPositionAndRotation(
                _duelCenter + stageRot * rivalLocal,
                stageRot * Quaternion.Euler(0f, 180f, 0f)
            );

            // Stamp additive Speed-Clone Afterimages!
            if (s.ghostOpacity > 0.18f)
            {
                _ghostTimer += Time.deltaTime;
                if (_ghostTimer >= 0.042f)
                {
                    _ghostTimer = 0f;
                    if (heroGhostPool != null && (_phase != Phase.Finisher || _heroWon))
                        heroGhostPool.SpawnGhost(_colorA, s.ghostOpacity * 0.55f, 0.22f);
                    if (rivalGhostPool != null && (_phase != Phase.Finisher || !_heroWon))
                        rivalGhostPool.SpawnGhost(_colorB, s.ghostOpacity * 0.55f, 0.22f);
                }
            }

            // Fire frame-accurate Cue Events (Clash impacts, Shunpo warps, Projectiles, KO Ground Slams!)
            if (_activeTimeline.events != null)
            {
                while (_nextEventIdx < _activeTimeline.events.Length &&
                       _phaseFrame >= _activeTimeline.events[_nextEventIdx].frame)
                {
                    BurstCueEventData ev = _activeTimeline.events[_nextEventIdx++];
                    Vector3 worldCuePos = _duelCenter + stageRot * (new Vector3(
                        ev.localOffset[0], ev.localOffset[1], ev.localOffset[2]) * stageScale);
                    HandleCueBuiltIn(ev, worldCuePos);
                    onCueTriggered?.Invoke(ev, worldCuePos);
                }
            }

            // Update Hyperspace Vortex speed-lines & Dynamic Speed Camera
            if (hyperspaceFX != null)
            {
                hyperspaceFX.SetVortexSpeed(s.vortexSpeed, stageRot);
            }
            UpdateDuelCamera(s, stageRot);

            // Check phase transitions (including early QTE blowout win!)
            bool earlyQteWin = _phase == Phase.ClashDuel
                && mode == BurstDirectorMode.PlayableQTE
                && Mathf.Abs(TugGauge) >= 99.5f
                && _phaseFrame >= fps * 1.0f;

            if (earlyQteWin || _phaseFrame >= _activeTimeline.totalFrames)
            {
                if (_phase == Phase.Intro)
                {
                    EnterPhase(Phase.ClashDuel, _data.clashDuel, heroClashDuelClip, rivalClashDuelClip);
                }
                else if (_phase == Phase.ClashDuel)
                {
                    _heroWon = mode == BurstDirectorMode.AutoShowcaseHeroWins
                        || (mode == BurstDirectorMode.PlayableQTE && TugGauge >= 0f);
                    if (_heroWon)
                        EnterPhase(Phase.Finisher, _data.heroWinBranch, heroWinFinisherClip, rivalDefeatedKOClip);
                    else
                        EnterPhase(Phase.Finisher, _data.rivalWinBranch, heroDefeatedKOClip, rivalWinFinisherClip);
                }
                else
                {
                    FinishBurstZone();
                }
            }
        }

        private void HandleCueBuiltIn(BurstCueEventData ev, Vector3 worldPos)
        {
            bool heavy = ev.type == "finisherImpact" || ev.type == "groundSlamKO";
            if (ev.type == "clashImpact" || ev.type == "projectileDeflect" || ev.type == "burstEnter" || heavy)
            {
                _shakeIntensity = Mathf.Max(_shakeIntensity, heavy ? 0.3f : 0.16f);
                if (hyperspaceFX != null) hyperspaceFX.TriggerClashBurst(worldPos, _colorA, _colorB, heavy);
            }
            if (ev.type == "shunpoWarp")
            {
                if (heroGhostPool != null && (ev.side == "hero" || ev.side == "both"))
                    heroGhostPool.SpawnGhost(_colorA, 0.65f, 0.28f);
                if (rivalGhostPool != null && (ev.side == "rival" || ev.side == "both"))
                    rivalGhostPool.SpawnGhost(_colorB, 0.65f, 0.28f);
            }
            if (ev.type == "projectileVolley" && hyperspaceFX != null)
            {
                Vector3 from = ev.side == "hero"
                    ? heroAnimator.transform.position + Vector3.up * 1.32f
                    : rivalAnimator.transform.position + Vector3.up * 1.32f;
                Vector3 to = ev.side == "hero"
                    ? rivalAnimator.transform.position + Vector3.up * 1.32f
                    : heroAnimator.transform.position + Vector3.up * 1.32f;
                hyperspaceFX.FireProjectileVolley(from, to, ev.side == "hero" ? _colorA : _colorB, 3);
            }
        }

        private void UpdateDuelCamera(BurstTrajectorySampleData s, Quaternion stageRot)
        {
            if (duelCamera == null || !takeOverCamera) return;

            duelCamera.fieldOfView = Mathf.Lerp(duelCamera.fieldOfView, s.camFov, Time.deltaTime * 12f);

            Vector3 pA = heroAnimator.transform.position + Vector3.up * 1.25f;
            Vector3 pB = rivalAnimator.transform.position + Vector3.up * 1.25f;
            Vector3 mid = (pA + pB) * 0.5f;
            float sep = Vector3.Distance(pA, pB);
            float radius = Mathf.Clamp(2.85f + sep * 0.65f, 3.2f, 6.8f) * stageScale;

            float camYaw = Time.time * 24f + 72f;
            Vector3 offset = stageRot * (Quaternion.Euler(0f, camYaw, 0f) * new Vector3(0f, 0.55f * stageScale, -radius));
            Vector3 desiredPos = mid + offset;

            duelCamera.transform.position = Vector3.Lerp(duelCamera.transform.position, desiredPos, Time.deltaTime * 7.5f);
            if (_shakeIntensity > 0.004f)
            {
                duelCamera.transform.position += UnityEngine.Random.insideUnitSphere * _shakeIntensity;
                _shakeIntensity *= Mathf.Pow(0.015f, Time.deltaTime);
            }
            duelCamera.transform.LookAt(mid);
        }

        private void EnterPhase(Phase next, BurstPhaseTimelineData timeline, AnimationClip clipA, AnimationClip clipB)
        {
            _phase = next;
            _activeTimeline = timeline;
            _phaseFrame = 0f;
            _nextEventIdx = 0;

            DestroyPlayables();
            if (clipA != null)
            {
                _heroGraph = PlayableGraph.Create("BurstZone_Hero");
                _heroGraph.SetTimeUpdateMode(DirectorUpdateMode.Manual);
                var output = AnimationPlayableOutput.Create(_heroGraph, "HeroAnim", heroAnimator);
                _heroPlayable = AnimationClipPlayable.Create(_heroGraph, clipA);
                output.SetSourcePlayable(_heroPlayable);
                _heroGraph.Play();
            }
            if (clipB != null)
            {
                _rivalGraph = PlayableGraph.Create("BurstZone_Rival");
                _rivalGraph.SetTimeUpdateMode(DirectorUpdateMode.Manual);
                var output = AnimationPlayableOutput.Create(_rivalGraph, "RivalAnim", rivalAnimator);
                _rivalPlayable = AnimationClipPlayable.Create(_rivalGraph, clipB);
                output.SetSourcePlayable(_rivalPlayable);
                _rivalGraph.Play();
            }
        }

        private void FinishBurstZone()
        {
            IsPlaying = false;
            _phase = Phase.Idle;
            DestroyPlayables();

            if (hyperspaceFX != null) hyperspaceFX.Deactivate();
            if (duelCamera != null && takeOverCamera)
            {
                duelCamera.fieldOfView = _savedCamFov;
                duelCamera.transform.SetPositionAndRotation(_savedCamPos, _savedCamRot);
            }
            onBurstZoneFinished?.Invoke(_heroWon);
        }

        private void DestroyPlayables()
        {
            if (_heroGraph.IsValid()) _heroGraph.Destroy();
            if (_rivalGraph.IsValid()) _rivalGraph.Destroy();
        }

        private static BurstTrajectorySampleData SampleTrajectory(BurstPhaseTimelineData tl, float frame)
        {
            var arr = tl.samples;
            if (arr == null || arr.Length == 0)
            {
                return new BurstTrajectorySampleData
                {
                    heroPos = new[] { 0f, 0f, -0.7f },
                    rivalPos = new[] { 0f, 0f, 0.7f },
                    camFov = 43f,
                    vortexSpeed = 1f
                };
            }
            if (frame <= arr[0].frame) return arr[0];
            int last = arr.Length - 1;
            if (frame >= arr[last].frame) return arr[last];

            for (int i = 0; i < last; i++)
            {
                if (frame >= arr[i].frame && frame <= arr[i + 1].frame)
                {
                    var a = arr[i];
                    var b = arr[i + 1];
                    float t = Mathf.InverseLerp(a.frame, b.frame, frame);
                    return new BurstTrajectorySampleData
                    {
                        frame = Mathf.RoundToInt(frame),
                        orbitDeg = Mathf.LerpAngle(a.orbitDeg, b.orbitDeg, t),
                        heroPos = new[]
                        {
                            Mathf.Lerp(a.heroPos[0], b.heroPos[0], t),
                            Mathf.Lerp(a.heroPos[1], b.heroPos[1], t),
                            Mathf.Lerp(a.heroPos[2], b.heroPos[2], t)
                        },
                        rivalPos = new[]
                        {
                            Mathf.Lerp(a.rivalPos[0], b.rivalPos[0], t),
                            Mathf.Lerp(a.rivalPos[1], b.rivalPos[1], t),
                            Mathf.Lerp(a.rivalPos[2], b.rivalPos[2], t)
                        },
                        camFov = Mathf.Lerp(a.camFov, b.camFov, t),
                        ghostOpacity = Mathf.Lerp(a.ghostOpacity, b.ghostOpacity, t),
                        vortexSpeed = Mathf.Lerp(a.vortexSpeed, b.vortexSpeed, t),
                        inHitstop = a.inHitstop
                    };
                }
            }
            return arr[last];
        }
    }
}
`;
}

function generateAfterimageGhostPoolCs(): string {
  return `// ============================================================================
// CourtRig — Shonen Speed-Clone Afterimage Ghost Pool (SkinnedMeshRenderer.BakeMesh)
//
// Install Path:
//   Assets/Animations/HandToHand/ShonenStudio/BurstZone/Runtime/ShonenAfterimageGhostPool.cs
//
// Attach directly onto your Hero and Rival character GameObjects in Unity.
// Automatically bakes pooled translucent additive 3D ghost clones trailing behind
// dashes, Gun-Kata weaves, Bow-Shield parries, and Shunpo flash-steps!
// ============================================================================
using System.Collections.Generic;
using UnityEngine;

namespace ShonenCombatStudio.BurstZone.Runtime
{
    public sealed class ShonenAfterimageGhostPool : MonoBehaviour
    {
        [Tooltip("Optional custom additive/hologram material. If empty, a clean URP/Built-in additive fallback is created automatically.")]
        public Material ghostMaterialOverride;

        [Tooltip("Number of pooled ghost slots per character (zero runtime GC after warmup).")]
        public int poolSize = 6;

        private sealed class GhostInstance
        {
            public GameObject root;
            public Mesh[] meshes;
            public Material mat;
            public float life;
            public float maxLife;
            public float startAlpha;
        }

        private SkinnedMeshRenderer[] _skinnedRenderers;
        private readonly List<GhostInstance> _pool = new List<GhostInstance>();
        private int _nextIdx;

        private void Awake()
        {
            _skinnedRenderers = GetComponentsInChildren<SkinnedMeshRenderer>(includeInactive: false);
            Shader fallbackShader =
                Shader.Find("Universal Render Pipeline/Particles/Unlit") ??
                Shader.Find("Particles/Standard Unlit") ??
                Shader.Find("Sprites/Default");

            for (int i = 0; i < Mathf.Max(2, poolSize); i++)
            {
                var root = new GameObject($"ShonenGhost_{name}_{i}");
                root.SetActive(false);

                Material mat = ghostMaterialOverride != null
                    ? new Material(ghostMaterialOverride)
                    : new Material(fallbackShader);
                ConfigureAdditiveMaterial(mat);

                var meshes = new Mesh[_skinnedRenderers.Length];
                for (int r = 0; r < _skinnedRenderers.Length; r++)
                {
                    var child = new GameObject($"Part_{r}");
                    child.transform.SetParent(root.transform, false);
                    var mf = child.AddComponent<MeshFilter>();
                    var mr = child.AddComponent<MeshRenderer>();
                    meshes[r] = new Mesh { name = $"BakedGhost_{i}_{r}" };
                    mf.sharedMesh = meshes[r];
                    mr.sharedMaterial = mat;
                    mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                    mr.receiveShadows = false;
                }

                _pool.Add(new GhostInstance { root = root, meshes = meshes, mat = mat });
            }
        }

        public void SpawnGhost(Color tint, float alpha, float durationSec)
        {
            if (_pool.Count == 0 || _skinnedRenderers == null || _skinnedRenderers.Length == 0) return;

            GhostInstance g = _pool[_nextIdx % _pool.Count];
            _nextIdx++;

            g.root.transform.SetPositionAndRotation(Vector3.zero, Quaternion.identity);
            for (int r = 0; r < _skinnedRenderers.Length; r++)
            {
                var smr = _skinnedRenderers[r];
                if (smr == null) continue;
                smr.BakeMesh(g.meshes[r], useScale: true);
                Transform child = g.root.transform.GetChild(r);
                child.SetPositionAndRotation(smr.transform.position, smr.transform.rotation);
            }

            g.life = durationSec;
            g.maxLife = Mathf.Max(0.05f, durationSec);
            g.startAlpha = Mathf.Clamp01(alpha);
            SetMaterialColor(g.mat, tint, g.startAlpha);
            g.root.SetActive(true);
        }

        private void Update()
        {
            float dt = Time.deltaTime;
            for (int i = 0; i < _pool.Count; i++)
            {
                var g = _pool[i];
                if (!g.root.activeSelf) continue;
                g.life -= dt;
                if (g.life <= 0f)
                {
                    g.root.SetActive(false);
                    continue;
                }
                float ratio = g.life / g.maxLife;
                Color c = GetMaterialColor(g.mat);
                SetMaterialColor(g.mat, c, g.startAlpha * ratio);
            }
        }

        private void OnDestroy()
        {
            for (int i = 0; i < _pool.Count; i++)
            {
                if (_pool[i].root != null) Destroy(_pool[i].root);
                if (_pool[i].mat != null) Destroy(_pool[i].mat);
                if (_pool[i].meshes != null)
                {
                    for (int m = 0; m < _pool[i].meshes.Length; m++)
                        if (_pool[i].meshes[m] != null) Destroy(_pool[i].meshes[m]);
                }
            }
        }

        private static void ConfigureAdditiveMaterial(Material mat)
        {
            if (mat.HasProperty("_Surface")) mat.SetFloat("_Surface", 1f); // Transparent (URP)
            if (mat.HasProperty("_Blend")) mat.SetFloat("_Blend", 2f);     // Additive (URP)
            if (mat.HasProperty("_ZWrite")) mat.SetFloat("_ZWrite", 0f);
            mat.renderQueue = 3100;
        }

        private static Color GetMaterialColor(Material mat)
        {
            if (mat.HasProperty("_BaseColor")) return mat.GetColor("_BaseColor");
            if (mat.HasProperty("_Color")) return mat.GetColor("_Color");
            return Color.cyan;
        }

        private static void SetMaterialColor(Material mat, Color rgb, float a)
        {
            Color c = new Color(rgb.r, rgb.g, rgb.b, a);
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", c);
            if (mat.HasProperty("_Color")) mat.SetColor("_Color", c);
        }
    }
}
`;
}

function generateHyperspaceVortexFxCs(): string {
  return `// ============================================================================
// CourtRig — Procedural Hyperspace Speed-Line Vortex, Clash Starburst & Tracer FX
//
// Install Path:
//   Assets/Animations/HandToHand/ShonenStudio/BurstZone/Runtime/ShonenHyperspaceVortexFX.cs
//
// Zero External Assets Required:
//   Generates the glowing hyperspace speed-line cylinder, clash impact starbursts,
//   and flying arrow/bullet tracer streaks procedurally at runtime so your Burst Zone
//   immediately replicates CourtRig's DBZ Budokai aesthetic in Unity!
// ============================================================================
using UnityEngine;

namespace ShonenCombatStudio.BurstZone.Runtime
{
    public sealed class ShonenHyperspaceVortexFX : MonoBehaviour
    {
        public int speedLineCount = 48;
        public float vortexRadius = 5.5f;

        private Transform _vortexRoot;
        private Transform[] _lines;
        private float[] _angles;
        private float[] _radii;
        private float[] _heights;
        private float[] _zOffsets;
        private float[] _speeds;
        private Material _matA;
        private Material _matB;
        private Transform _starburst;
        private float _starTimer;
        private float _vortexSpeed = 1f;
        private bool _active;

        private struct Tracer
        {
            public Transform tr;
            public Vector3 vel;
            public float life;
        }
        private Tracer[] _tracers;
        private int _nextTracer;

        private void Awake()
        {
            Shader sh =
                Shader.Find("Universal Render Pipeline/Particles/Unlit") ??
                Shader.Find("Particles/Standard Unlit") ??
                Shader.Find("Sprites/Default");
            _matA = new Material(sh);
            _matB = new Material(sh);

            _vortexRoot = new GameObject("BurstHyperspaceVortex").transform;
            _vortexRoot.SetParent(transform, false);

            _lines = new Transform[speedLineCount];
            _angles = new float[speedLineCount];
            _radii = new float[speedLineCount];
            _heights = new float[speedLineCount];
            _zOffsets = new float[speedLineCount];
            _speeds = new float[speedLineCount];

            for (int i = 0; i < speedLineCount; i++)
            {
                var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
                Destroy(go.GetComponent<Collider>());
                go.transform.SetParent(_vortexRoot, false);
                go.transform.localScale = new Vector3(0.03f, 0.03f, 2.6f + (i % 4) * 1.1f);
                go.GetComponent<Renderer>().sharedMaterial = i % 2 == 0 ? _matA : _matB;
                _lines[i] = go.transform;
                _angles[i] = (i / (float)speedLineCount) * Mathf.PI * 2f;
                _radii[i] = vortexRadius + (i % 4) * 1.2f;
                _heights[i] = 0.4f + ((i * 1.37f) % 4.8f);
                _zOffsets[i] = ((i * 2.13f) % 20f) - 10f;
                _speeds[i] = 14f + (i % 5) * 4.5f;
            }

            // Clash Starburst
            _starburst = new GameObject("ClashStarburst").transform;
            _starburst.SetParent(transform, false);
            for (int i = 0; i < 6; i++)
            {
                var ray = GameObject.CreatePrimitive(PrimitiveType.Cube);
                Destroy(ray.GetComponent<Collider>());
                ray.transform.SetParent(_starburst, false);
                ray.transform.localScale = new Vector3(1.8f, 0.06f, 0.06f);
                ray.transform.localRotation = Quaternion.Euler(i * 30f, i * 60f, i * 45f);
                ray.GetComponent<Renderer>().sharedMaterial = i % 2 == 0 ? _matA : _matB;
            }
            _starburst.gameObject.SetActive(false);

            // Pooled Projectile Tracers (12)
            _tracers = new Tracer[12];
            for (int i = 0; i < _tracers.Length; i++)
            {
                var bolt = GameObject.CreatePrimitive(PrimitiveType.Cube);
                Destroy(bolt.GetComponent<Collider>());
                bolt.transform.SetParent(transform, false);
                bolt.transform.localScale = new Vector3(0.025f, 0.025f, 0.85f);
                bolt.GetComponent<Renderer>().sharedMaterial = i % 2 == 0 ? _matA : _matB;
                bolt.SetActive(false);
                _tracers[i] = new Tracer { tr = bolt.transform };
            }

            _vortexRoot.gameObject.SetActive(false);
        }

        public void Activate(Vector3 center, Quaternion rot, Color colorA, Color colorB)
        {
            _active = true;
            _vortexRoot.SetPositionAndRotation(center, rot);
            SetMatColor(_matA, colorA, 0.72f);
            SetMatColor(_matB, colorB, 0.72f);
            _vortexRoot.gameObject.SetActive(true);
        }

        public void Deactivate()
        {
            _active = false;
            _vortexRoot.gameObject.SetActive(false);
            _starburst.gameObject.SetActive(false);
        }

        public void SetVortexSpeed(float speedMult, Quaternion stageRot)
        {
            _vortexSpeed = speedMult;
            if (_vortexRoot != null) _vortexRoot.rotation = stageRot;
        }

        public void TriggerClashBurst(Vector3 worldPos, Color colorA, Color colorB, bool heavy)
        {
            _starburst.position = worldPos;
            _starburst.localScale = Vector3.one * (heavy ? 1.6f : 1.0f);
            _starburst.gameObject.SetActive(true);
            _starTimer = heavy ? 0.34f : 0.2f;
        }

        public void FireProjectileVolley(Vector3 from, Vector3 to, Color tint, int count)
        {
            Vector3 dir = (to - from).normalized;
            for (int k = 0; k < count; k++)
            {
                int idx = _nextTracer++ % _tracers.Length;
                Vector3 spread = (dir + Random.insideUnitSphere * 0.08f).normalized;
                _tracers[idx].tr.position = from;
                _tracers[idx].tr.rotation = Quaternion.LookRotation(spread, Vector3.up);
                _tracers[idx].vel = spread * 24f;
                _tracers[idx].life = 0.25f;
                _tracers[idx].tr.gameObject.SetActive(true);
            }
        }

        private void Update()
        {
            float dt = Time.deltaTime;
            if (_active && _lines != null)
            {
                for (int i = 0; i < _lines.Length; i++)
                {
                    _zOffsets[i] += _speeds[i] * _vortexSpeed * dt;
                    if (_zOffsets[i] > 10f) _zOffsets[i] -= 20f;
                    _lines[i].localPosition = new Vector3(
                        Mathf.Cos(_angles[i]) * _radii[i],
                        _heights[i],
                        Mathf.Sin(_angles[i]) * _radii[i] * 0.55f + _zOffsets[i]
                    );
                }
            }

            if (_starTimer > 0f)
            {
                _starTimer -= dt;
                _starburst.Rotate(0f, 540f * dt, -360f * dt);
                _starburst.localScale += Vector3.one * (dt * 2.8f);
                if (_starTimer <= 0f) _starburst.gameObject.SetActive(false);
            }

            if (_tracers != null)
            {
                for (int i = 0; i < _tracers.Length; i++)
                {
                    if (_tracers[i].life <= 0f) continue;
                    _tracers[i].life -= dt;
                    _tracers[i].tr.position += _tracers[i].vel * dt;
                    if (_tracers[i].life <= 0f) _tracers[i].tr.gameObject.SetActive(false);
                }
            }
        }

        private static void SetMatColor(Material m, Color c, float a)
        {
            Color col = new Color(c.r, c.g, c.b, a);
            if (m.HasProperty("_BaseColor")) m.SetColor("_BaseColor", col);
            if (m.HasProperty("_Color")) m.SetColor("_Color", col);
        }
    }
}
`;
}

function generateBurstZoneUnityReadme(
  bakedList: BakedBurstMatchupResult[],
  tuning: CombatTuningOptions,
): string {
  const matchupLines = bakedList
    .map(
      (b) =>
        `  - ${b.matchup.title} (${b.matchup.weaponA.toUpperCase()} vs ${b.matchup.weaponB.toUpperCase()})\n` +
        `      JSON: burst_data/${b.matchup.id}_BurstChoreography.json\n` +
        `      Clips (8 synced): ${b.choreography.intro.heroClipName}, ${b.choreography.intro.rivalClipName},\n` +
        `                        ${b.choreography.clashDuel.heroClipName}, ${b.choreography.clashDuel.rivalClipName},\n` +
        `                        ${b.choreography.heroWinBranch.heroClipName}, ${b.choreography.heroWinBranch.rivalClipName},\n` +
        `                        ${b.choreography.rivalWinBranch.heroClipName}, ${b.choreography.rivalWinBranch.rivalClipName}`,
    )
    .join('\n');

  return `================================================================================
COURTRIG — SHONEN BURST ZONE 1:1 UNITY 6 DUAL-FIGHTER EXPORT PACK
================================================================================

WHAT MAKES THIS 1:1 TO COURTRIG IN UNITY 6
------------------------------------------
1. BAKED 60 FPS DUAL-FIGHTER MONTAGES (52-Bone Mixamo Humanoid FBX):
   Every procedural layer from CourtRig is baked directly into the exported clips:
   - DBZ Budokai non-linear speed rhythm (2.5x dash-in -> crisp hitstop -> 2.8x counter flurry)
   - Quincy Reishi Bow-Shield Parry & Bow-Limb Riposte Bash stances
   - Dual Gunslinger Matrix Gun-Kata slip-weave evasion & target aiming
   - Full 22-bone articulated Shonen Knockout / Defeat animations (guard-break stagger,
     gut-fold blowback & ground skid, 360-deg sky-launch crater slam, and one-knee collapse!)
   - Plus 3 standalone reusable KO clips: BZ_KO_KnockbackSpin, BZ_KO_SkyLaunchDrop, BZ_KO_ShatterKneel!

2. EXACT 60 FPS DUAL-FIGHTER CHOREOGRAPHY JSON (burst_data/*_BurstChoreography.json):
   Contains Unity Left-Handed (+X Right, +Y Up, +Z Forward) synchronized stage trajectories
   for BOTH Hero and Rival, arena orbit rotations, instant Shunpo flash-step snaps, dynamic
   camera FOV kicks (35.5° hitstop punch-in <-> 53.5° hyperspace rush), speed-clone ghost
   opacity curves, and frame-accurate VFX/SFX cue events!

3. ZERO-DEPENDENCY UNITY 6 C# RUNTIME SUITE:
   - ShonenBurstZoneUnityImporter.cs  -> Auto-configures 52-bone Humanoid FBX import (0.2f precision)
   - ShonenBurstZoneDirector.cs       -> Drives BOTH Hero & Rival Animators frame-locked via
                                         Unity Playables (NO AnimatorController wiring needed!),
                                         handles Playable QTE button-mashing OR Auto-Showcase,
                                         branches cleanly into Hero Win + Rival KO / Rival Win + Hero KO!
   - ShonenAfterimageGhostPool.cs     -> SkinnedMeshRenderer.BakeMesh translucent 3D speed-clones!
   - ShonenHyperspaceVortexFX.cs      -> Procedural hyperspace speed-lines, starbursts & bolt tracers!

INCLUDED MATCHUPS (${bakedList.length})
---------------------------------------
${matchupLines}

4-STEP UNITY 6 QUICKSTART
-------------------------
Step 1: Unzip this archive and run Blender 3.6–4.x to generate all Humanoid FBX clips:
          blender --background --python 01_Blender_Export_BurstZone_FBX.py
        This outputs ./fbx/*.fbx (exact 52-bone Mixamo Humanoid @ 60 FPS) + Studio .blend.

Step 2: Copy the Assets/ folder directly into your Unity 6 project root first so
        ShonenBurstZoneUnityImporter.cs compiles before the FBX files import.

Step 3: Copy ./fbx/*.fbx into:
          Assets/Animations/HandToHand/ShonenStudio/BurstZone/FBX/
        and copy ./burst_data/*.json into:
          Assets/Animations/HandToHand/ShonenStudio/BurstZone/Data/

Step 4: In your Unity scene:
        a) Place your Hero and Rival Humanoid characters facing each other (~1.5m–3m apart).
        b) Add ShonenAfterimageGhostPool onto Hero and Rival (optional, gives instant speed-clones!).
        c) Create an empty GameObject "BurstZoneDirector" and attach:
           - ShonenBurstZoneDirector
           - ShonenHyperspaceVortexFX (optional, gives instant hyperspace vortex & clash starbursts!)
        d) Drag Hero Animator, Rival Animator, Main Camera, the Choreography JSON TextAsset,
           and the 8 matching FBX AnimationClips into the Inspector slots.
        e) Hit Play! Press [Space / J / K] during the clash to win the QTE tug-of-war, or switch
           Mode to AutoShowcaseHeroWins / AutoShowcaseRivalWins for a scripted cinematic montage!
        f) To trigger from your own combat script when two players clash:
             burstDirector.StartBurstZone();

EXPORT SETTINGS
---------------
Stance: ${tuning.mirror ? 'Southpaw (Mirrored)' : 'Orthodox'}
FPS: 60 FPS Baked (Exact Frame-Locked Dual-Fighter Sync)
`;
}

/**
 * Packages the active Burst Zone matchup as a complete 1:1 Unity 6 Dual-Fighter Montage ZIP.
 */
export function buildBurstZoneUnityZip(
  matchup: BurstZoneMatchupSpec,
  solvedTrackMap: Map<string, CombatSolvedTrack>,
  allClips: CombatClipSpec[],
  tuning: CombatTuningOptions,
): { blob: Blob; clipCount: number } {
  const baked = bakeBurstZoneMatchupForUnity(matchup, solvedTrackMap, allClips, tuning);
  const koTracks = bakeStandaloneKnockoutTracks(solvedTrackMap, tuning);
  const allTracks = [...baked.tracks, ...koTracks];

  const entries: ZipEntryInput[] = [
    {
      path: '01_Blender_Export_BurstZone_FBX.py',
      data: generateShonenBlenderScript(allTracks, tuning, `BurstZone_${matchup.id}`),
    },
    {
      path: `burst_data/${matchup.id}_BurstChoreography.json`,
      data: `${JSON.stringify(baked.choreography, null, 2)}\n`,
    },
    {
      path: 'Assets/Animations/HandToHand/ShonenStudio/BurstZone/Editor/ShonenBurstZoneUnityImporter.cs',
      data: generateBurstZoneUnityImporterCs(),
    },
    {
      path: 'Assets/Animations/HandToHand/ShonenStudio/BurstZone/Runtime/ShonenBurstZoneDirector.cs',
      data: generateBurstZoneDirectorCs(),
    },
    {
      path: 'Assets/Animations/HandToHand/ShonenStudio/BurstZone/Runtime/ShonenAfterimageGhostPool.cs',
      data: generateAfterimageGhostPoolCs(),
    },
    {
      path: 'Assets/Animations/HandToHand/ShonenStudio/BurstZone/Runtime/ShonenHyperspaceVortexFX.cs',
      data: generateHyperspaceVortexFxCs(),
    },
    {
      path: 'README_BURSTZONE_UNITY6.txt',
      data: generateBurstZoneUnityReadme([baked], tuning),
    },
  ];

  return {
    blob: buildZipArchive(entries),
    clipCount: allTracks.length,
  };
}

/**
 * Packages ALL 10 unique weapon-class Burst Zone matchups into one master 1:1 Unity 6 ZIP!
 */
export function buildAllBurstZoneMatchupsUnityZip(
  solvedTrackMap: Map<string, CombatSolvedTrack>,
  allClips: CombatClipSpec[],
  tuning: CombatTuningOptions,
): { blob: Blob; clipCount: number; matchupCount: number } {
  const bakedList: BakedBurstMatchupResult[] = [];
  const allTracks: CombatSolvedTrack[] = [];

  for (const m of CANONICAL_BURST_MATCHUPS) {
    const baked = bakeBurstZoneMatchupForUnity(m, solvedTrackMap, allClips, tuning);
    bakedList.push(baked);
    allTracks.push(...baked.tracks);
  }
  const koTracks = bakeStandaloneKnockoutTracks(solvedTrackMap, tuning);
  allTracks.push(...koTracks);

  const entries: ZipEntryInput[] = [
    {
      path: '01_Blender_Export_BurstZone_FBX.py',
      data: generateShonenBlenderScript(allTracks, tuning, 'BurstZone_All10Matchups'),
    },
    ...bakedList.map((b) => ({
      path: `burst_data/${b.matchup.id}_BurstChoreography.json`,
      data: `${JSON.stringify(b.choreography, null, 2)}\n`,
    })),
    {
      path: 'Assets/Animations/HandToHand/ShonenStudio/BurstZone/Editor/ShonenBurstZoneUnityImporter.cs',
      data: generateBurstZoneUnityImporterCs(),
    },
    {
      path: 'Assets/Animations/HandToHand/ShonenStudio/BurstZone/Runtime/ShonenBurstZoneDirector.cs',
      data: generateBurstZoneDirectorCs(),
    },
    {
      path: 'Assets/Animations/HandToHand/ShonenStudio/BurstZone/Runtime/ShonenAfterimageGhostPool.cs',
      data: generateAfterimageGhostPoolCs(),
    },
    {
      path: 'Assets/Animations/HandToHand/ShonenStudio/BurstZone/Runtime/ShonenHyperspaceVortexFX.cs',
      data: generateHyperspaceVortexFxCs(),
    },
    {
      path: 'README_BURSTZONE_UNITY6.txt',
      data: generateBurstZoneUnityReadme(bakedList, tuning),
    },
  ];

  return {
    blob: buildZipArchive(entries),
    clipCount: allTracks.length,
    matchupCount: bakedList.length,
  };
}
