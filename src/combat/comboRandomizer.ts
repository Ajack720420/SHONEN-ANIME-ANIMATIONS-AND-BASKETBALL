import { CombatClipSpec, ComboContinuityMode, LimbCode } from './combatRigSpec';
import {
  clipLaunchesOpponent,
  clipSpikesOpponentDown,
  clipStartsInSky,
  evaluateStageTransformAtFrame,
} from './adaptiveContinuity';

export type RandomizerWeaponClass = 'h2h' | 'sword' | 'bow' | 'pistols';

export interface WeaponClassOption {
  id: RandomizerWeaponClass;
  label: string;
  shortLabel: string;
  accent: 'rose' | 'amber' | 'cyan' | 'violet';
}

export const RANDOMIZER_WEAPON_CLASSES: WeaponClassOption[] = [
  { id: 'h2h', label: 'Hand-to-Hand', shortLabel: 'Hand-to-Hand', accent: 'amber' },
  { id: 'sword', label: 'Sword', shortLabel: 'Sword', accent: 'rose' },
  { id: 'bow', label: 'Archer (Bow)', shortLabel: 'Archer', accent: 'cyan' },
  { id: 'pistols', label: 'Dual Guns', shortLabel: 'Dual Guns', accent: 'violet' },
];

export interface RandomizedComboResult {
  weaponClass: RandomizerWeaponClass;
  continuityMode: ComboContinuityMode;
  title: string;
  routeLabel: 'Grounded Flow' | 'Sky-Launch Flow' | 'Adaptive Air Mix';
  clipIds: string[];
  clips: CombatClipSpec[];
}

export function getClipWeaponClass(clip: CombatClipSpec): RandomizerWeaponClass {
  if (clip.weaponMode === 'dualPistols' || clip.category === 'gunslinger') return 'pistols';
  if (clip.weaponMode === 'reishiBow' || clip.category === 'quincy') return 'bow';
  if (clip.weaponMode === 'katana' || clip.category === 'soulreaper') return 'sword';
  return 'h2h';
}

export function getAttackClipsForWeaponClass(
  allClips: CombatClipSpec[],
  weaponClass: RandomizerWeaponClass,
): CombatClipSpec[] {
  return allClips.filter((c) => !c.isLoop && getClipWeaponClass(c) === weaponClass);
}

function startsInSky(clip: CombatClipSpec): boolean {
  return clipStartsInSky(clip);
}

function launchesDummySky(clip: CombatClipSpec): boolean {
  return clipLaunchesOpponent(clip);
}

function spikesDummyDown(clip: CombatClipSpec): boolean {
  return clipSpikesOpponentDown(clip);
}

function isFinisherClip(clip: CombatClipSpec): boolean {
  return (
    clip.unityRole === 'finisher' ||
    spikesDummyDown(clip) ||
    clip.id === 'quincy_05' ||
    clip.id === 'quincy_v05'
  );
}

/**
 * True if a clip is natively aerial-compatible without needing adaptive teleportation or aim overrides
 * (starts in the sky, or is explicitly tagged as an airSmash / meteor spike).
 */
export function isStrictlyAerialCompatible(clip: CombatClipSpec): boolean {
  if (startsInSky(clip)) return true;
  if (clip.unityRole === 'airSmash') return true;
  if (clip.stageChoreography?.dummyActions?.some((a) => a.action === 'airJuggle' || a.action === 'spikeDown')) {
    return true;
  }
  return false;
}

function getClipStartStage(clip: CombatClipSpec): { pos: [number, number, number]; yaw: number } {
  const tr = evaluateStageTransformAtFrame(clip.stageChoreography, 0);
  return { pos: tr.pos, yaw: tr.yawDeg };
}

function getClipCancelStage(clip: CombatClipSpec): { pos: [number, number, number]; yaw: number } {
  const tr = evaluateStageTransformAtFrame(clip.stageChoreography, clip.cancel);
  return { pos: tr.pos, yaw: tr.yawDeg };
}

function shortestYawDeltaDeg(a: number, b: number): number {
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return Math.abs(d);
}

function getLimbSide(limb?: LimbCode): 'L' | 'R' | 'C' {
  if (!limb) return 'C';
  if (limb === 'LH' || limb === 'LF' || limb === 'LK') return 'L';
  if (limb === 'RH' || limb === 'RF' || limb === 'RK') return 'R';
  return 'C';
}

function getLimbPlane(limb?: LimbCode): 'hand' | 'foot' | 'head' {
  if (!limb) return 'hand';
  if (limb === 'RF' || limb === 'LF' || limb === 'RK' || limb === 'LK') return 'foot';
  if (limb === 'HD') return 'head';
  return 'hand';
}

/**
 * Kinetic Flow Scorer: ranks how smoothly `cand` follows `prev` in 3D space,
 * facing direction, stance readiness, and left-right martial-arts cadence.
 */
function scoreTransitionFlow(
  prev: CombatClipSpec | undefined,
  cand: CombatClipSpec,
  recentIds: Set<string>,
  ignoreElevationPenalty = false,
): number {
  let w = 1.0;

  // Freshness bias so repeated Randomize clicks always feel surprising
  if (recentIds.has(cand.id)) w *= 0.25;
  // Subtle boost to signature flashy techniques while keeping full-bank variety
  if (cand.title.startsWith('★')) w *= 1.25;

  if (!prev) {
    // Opener preference: clean stance-start clips flow best on entry!
    if (!cand.chainFrom) w *= 1.65;
    return w;
  }

  // 1. Direct authored chain pair gets a gentle natural harmony boost
  if (cand.chainFrom?.clipId === prev.id) {
    w *= 1.55;
  } else if (!cand.chainFrom) {
    w *= 1.35;
  }

  // 2. Stage-Position Proximity & Facing Alignment
  const prevEnd = getClipCancelStage(prev);
  const candStart = getClipStartStage(cand);
  const distXZ = Math.hypot(candStart.pos[0] - prevEnd.pos[0], candStart.pos[2] - prevEnd.pos[2]);
  const distY = Math.abs(candStart.pos[1] - prevEnd.pos[1]);
  const yawDiff = shortestYawDeltaDeg(prevEnd.yaw, candStart.yaw);

  if (ignoreElevationPenalty || distY < 0.4) {
    if (distXZ < 0.55) w *= 2.2;
    else if (distXZ < 1.25) w *= 1.5;
    else if (distXZ > 2.2) w *= 0.5;

    if (yawDiff < 35) w *= 1.55;
    else if (yawDiff > 110) w *= 0.6;
  }

  // 3. Martial-Arts Kinetic Rhythm: alternate left/right limbs & mix punches with kicks!
  const prevLastLimb = prev.limbs[prev.limbs.length - 1];
  const candFirstLimb = cand.limbs[0];
  const prevSide = getLimbSide(prevLastLimb);
  const candSide = getLimbSide(candFirstLimb);
  if (prevSide !== 'C' && candSide !== 'C' && prevSide !== candSide) {
    w *= 1.45;
  }
  if (getLimbPlane(prevLastLimb) !== getLimbPlane(candFirstLimb)) {
    w *= 1.3;
  }

  // 4. Cross-style mash-up bonus
  if (cand.styleGroup !== prev.styleGroup) {
    w *= 1.35;
  }

  return Math.max(0.05, w);
}

function weightedFlowPick(
  candidates: CombatClipSpec[],
  usedIds: Set<string>,
  recentIds: Set<string>,
  prevClip?: CombatClipSpec,
  ignoreElevationPenalty = false,
): CombatClipSpec | null {
  const fresh = candidates.filter((c) => !usedIds.has(c.id));
  const pool = fresh.length > 0 ? fresh : candidates;
  if (pool.length === 0) return null;

  const weights = pool.map((c) =>
    scoreTransitionFlow(prevClip, c, recentIds, ignoreElevationPenalty),
  );
  const total = weights.reduce((acc, w) => acc + w, 0);
  let r = Math.random() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

const TITLE_PREFIXES: Record<RandomizerWeaponClass, string[]> = {
  h2h: ['Dragon Rush', 'Lotus Fury', 'Thunder Fist', 'Shadow Blitz', 'Meteor Fang', 'Supersonic'],
  sword: ['Crimson Edge', 'Tempest Blade', 'Flash Fang', 'Phantom Slash', 'Eclipse Cut', 'Zero-Frame'],
  bow: ['Heilig Storm', 'Azure Volley', 'Starlight Rain', 'Sternritter', 'Reishi Gale', 'Sacred Arc'],
  pistols: ['Zero-G Barrage', 'Silver Eclipse', 'Desperado', 'Gun-Kata Storm', 'Phantom Trigger', 'Ricochet'],
};

const TITLE_SUFFIXES: Record<'Grounded Flow' | 'Sky-Launch Flow' | 'Adaptive Air Mix', string[]> = {
  'Grounded Flow': ['Mix-Up', 'Rush', 'Breaker', 'Blitz', 'Assault'],
  'Sky-Launch Flow': ['Sky-Chain', 'Air-Burst', 'Ascension', 'Meteor Drop', 'Heaven-Fall'],
  'Adaptive Air Mix': ['Flash Chase', 'Air Lock', 'Sky Pursuit', 'Shunpo Juggle', 'Zero-Drop'],
};

/**
 * Generates a physically & kinematically coherent Shonen combo drawn from the full
 * animation bank for the chosen weapon class (Hand-to-Hand, Sword, Archer, or Dual Guns).
 *
 * Supports 3 independently reversible Combo Continuity Modes:
 * - `adaptive` (default): Freely combines launchers with BOTH aerial and grounded weapon-class
 *   follow-ups (grounded melee flash-steps into mid-air; ranged aims upward & tracks airborne targets).
 * - `strictAerial`: Strictly enforces state-compatible aerial follow-ups after any launcher until
 *   the opponent is spiked down or lands — zero incompatible grounded fallbacks!
 * - `legacy`: Preserves original pre-adaptive selection logic for comparison & rollback.
 */
export function generateCoherentRandomCombo(
  allClips: CombatClipSpec[],
  weaponClass: RandomizerWeaponClass,
  length: 4 | 5 = 4,
  previousClipIds: string[] = [],
  continuityMode: ComboContinuityMode = 'adaptive',
): RandomizedComboResult | null {
  const bank = getAttackClipsForWeaponClass(allClips, weaponClass);
  if (bank.length === 0) return null;

  const recentSet = new Set(previousClipIds);
  const usedIds = new Set<string>();
  const picked: CombatClipSpec[] = [];

  const groundedOpeners = bank.filter(
    (c) =>
      !startsInSky(c) &&
      !isFinisherClip(c) &&
      !launchesDummySky(c) &&
      (c.unityRole === 'rush' || c.unityRole === 'dashAttack'),
  );
  const groundedMids = bank.filter(
    (c) => !startsInSky(c) && !isFinisherClip(c) && !launchesDummySky(c),
  );
  const groundedHeavies = groundedMids.filter(
    (c) =>
      c.unityRole === 'smash' ||
      c.unityRole === 'dashAttack' ||
      c.unityRole === 'airSmash',
  );
  const groundedFinishers = bank.filter((c) => !startsInSky(c) && isFinisherClip(c));
  const allNonFinishers = bank.filter((c) => !isFinisherClip(c));
  const allFinishers = bank.filter((c) => isFinisherClip(c));

  const skyLaunchers = bank.filter((c) => !startsInSky(c) && launchesDummySky(c));
  const aerialFollowUps = bank.filter((c) => isStrictlyAerialCompatible(c) && !isFinisherClip(c));
  const aerialFinishers = bank.filter((c) => isStrictlyAerialCompatible(c) && isFinisherClip(c));
  const strictSkyJuggles = bank.filter((c) => startsInSky(c) && !isFinisherClip(c));
  const strictSkyFinishers = bank.filter((c) => startsInSky(c) && isFinisherClip(c));

  let routeLabel: RandomizedComboResult['routeLabel'] = 'Grounded Flow';

  if (continuityMode === 'legacy') {
    // Original legacy route builder (preserved verbatim for rollback/comparison)
    const canDoSkyRoute =
      skyLaunchers.length > 0 && strictSkyJuggles.length > 0 && strictSkyFinishers.length > 0;
    const canDoGroundedRoute = groundedFinishers.length > 0 && groundedMids.length >= 2;
    const useSkyRoute = canDoSkyRoute && (!canDoGroundedRoute || Math.random() < 0.48);

    const pushLegacy = (primary: CombatClipSpec[], fallback: CombatClipSpec[]) => {
      const prev = picked[picked.length - 1];
      const chosen =
        weightedFlowPick(primary, usedIds, recentSet, prev) ??
        weightedFlowPick(fallback, usedIds, recentSet, prev) ??
        weightedFlowPick(bank, usedIds, recentSet, prev);
      if (chosen) {
        picked.push(chosen);
        usedIds.add(chosen.id);
      }
    };

    if (useSkyRoute) {
      routeLabel = 'Sky-Launch Flow';
      pushLegacy(groundedOpeners, groundedMids);
      if (length === 5) pushLegacy(groundedMids, groundedOpeners);
      pushLegacy(skyLaunchers, groundedHeavies);
      pushLegacy(strictSkyJuggles, strictSkyFinishers);
      pushLegacy(strictSkyFinishers, allFinishers);
    } else {
      routeLabel = 'Grounded Flow';
      pushLegacy(groundedOpeners, groundedMids);
      pushLegacy(groundedMids, groundedOpeners);
      if (length === 5) {
        pushLegacy(groundedHeavies.length > 0 ? groundedHeavies : groundedMids, groundedMids);
      }
      pushLegacy(groundedHeavies.length > 0 ? groundedHeavies : groundedMids, groundedMids);
      pushLegacy(groundedFinishers, allFinishers);
    }
  } else if (continuityMode === 'strictAerial') {
    // STRICT AERIAL MODE: State-machine guarded — once opponent is airborne, ONLY aerial-compatible clips are allowed!
    const hasStrictAerialRoute =
      skyLaunchers.length > 0 && (aerialFollowUps.length > 0 || aerialFinishers.length > 0);
    const hasGroundedRoute = groundedMids.length >= 2 && groundedFinishers.length > 0;
    const useSkyRoute = hasStrictAerialRoute && (!hasGroundedRoute || Math.random() < 0.58);

    const pushStateSafe = (
      primary: CombatClipSpec[],
      secondary: CombatClipSpec[],
      stateSafeFallback: CombatClipSpec[],
    ) => {
      const prev = picked[picked.length - 1];
      const chosen =
        weightedFlowPick(primary, usedIds, recentSet, prev) ??
        weightedFlowPick(secondary, usedIds, recentSet, prev) ??
        weightedFlowPick(stateSafeFallback, usedIds, recentSet, prev);
      if (chosen) {
        picked.push(chosen);
        usedIds.add(chosen.id);
      }
    };

    if (useSkyRoute) {
      routeLabel = 'Sky-Launch Flow';
      // 1. Grounded Opener (never launches prematurely)
      pushStateSafe(groundedOpeners, groundedMids, groundedMids.length > 0 ? groundedMids : allNonFinishers);
      // 2. (5-move only) Grounded mid-link before launch
      if (length === 5) {
        pushStateSafe(groundedMids, groundedOpeners, groundedMids.length > 0 ? groundedMids : allNonFinishers);
      }
      // 3. Launcher (sends opponent airborne!)
      pushStateSafe(skyLaunchers, skyLaunchers, skyLaunchers);
      // 4. Strictly aerial follow-up (never picks an incompatible grounded move!)
      const strictAirPool = aerialFollowUps.length > 0 ? aerialFollowUps : aerialFinishers;
      pushStateSafe(
        strictSkyJuggles.length > 0 ? strictSkyJuggles : strictAirPool,
        strictAirPool,
        strictAirPool,
      );
      // 5. Strictly aerial finisher / spike-down (returns opponent to mat cleanly)
      const strictEndPool =
        strictSkyFinishers.length > 0
          ? strictSkyFinishers
          : aerialFinishers.length > 0
            ? aerialFinishers
            : strictAirPool;
      pushStateSafe(strictEndPool, aerialFinishers, strictEndPool);
    } else {
      // Strictly grounded route (never accidentally launches without aerial follow-ups!)
      routeLabel = 'Grounded Flow';
      const safeGroundedPool = groundedMids.length > 0 ? groundedMids : bank.filter((c) => !startsInSky(c));
      pushStateSafe(groundedOpeners, safeGroundedPool, safeGroundedPool);
      pushStateSafe(groundedMids, groundedOpeners, safeGroundedPool);
      if (length === 5) {
        pushStateSafe(
          groundedHeavies.length > 0 ? groundedHeavies : safeGroundedPool,
          safeGroundedPool,
          safeGroundedPool,
        );
      }
      pushStateSafe(
        groundedHeavies.length > 0 ? groundedHeavies : safeGroundedPool,
        safeGroundedPool,
        safeGroundedPool,
      );
      pushStateSafe(
        groundedFinishers,
        groundedFinishers.length > 0 ? groundedFinishers : safeGroundedPool,
        safeGroundedPool,
      );
    }
  } else {
    // ADAPTIVE MODE (DEFAULT): Full weapon-class freedom!
    // Launchers can seamlessly chain into EITHER native sky moves OR grounded moves
    // (adaptiveContinuity automatically flash-steps melee attackers into mid-air and
    // procedurally aims ranged attackers upward at the airborne opponent!).
    const canLaunch = skyLaunchers.length > 0;
    const roll = Math.random();
    const useAdaptiveAirMix = canLaunch && roll < 0.62;

    const pushAdaptive = (
      primary: CombatClipSpec[],
      fallback: CombatClipSpec[],
      opponentAirborne: boolean,
    ) => {
      const prev = picked[picked.length - 1];
      const chosen =
        weightedFlowPick(primary, usedIds, recentSet, prev, opponentAirborne) ??
        weightedFlowPick(fallback, usedIds, recentSet, prev, opponentAirborne) ??
        weightedFlowPick(allNonFinishers, usedIds, recentSet, prev, opponentAirborne) ??
        weightedFlowPick(bank, usedIds, recentSet, prev, opponentAirborne);
      if (chosen) {
        picked.push(chosen);
        usedIds.add(chosen.id);
      }
    };

    if (useAdaptiveAirMix) {
      // Decide whether to launch early (slot 1 or 2) so there are 2-3 thrilling airborne follow-ups!
      const launchAtSlot = length === 5 ? (Math.random() < 0.55 ? 2 : 1) : 1;
      let opponentAirborne = false;
      let usedGroundedWhileAirborne = false;

      for (let slot = 0; slot < length; slot++) {
        const isLast = slot === length - 1;
        if (slot === 0) {
          // Crisp grounded opener
          pushAdaptive(groundedOpeners, groundedMids, false);
        } else if (slot === launchAtSlot) {
          // Launch opponent into the sky!
          pushAdaptive(skyLaunchers, groundedHeavies, false);
          opponentAirborne = true;
        } else if (isLast) {
          // Dramatic finisher: mix both native sky finishers AND grounded finishers (which adapt via flash-step smash or upward finisher volley!)
          const finishPool = opponentAirborne
            ? allFinishers.length > 0
              ? allFinishers
              : bank
            : groundedFinishers.length > 0
              ? groundedFinishers
              : allFinishers;
          pushAdaptive(finishPool, allFinishers, opponentAirborne);
        } else if (opponentAirborne) {
          // Airborne follow-up: allow BOTH grounded weapon-class moves (adaptive flash-step / ranged air-track!)
          // AND native aerial juggles for maximum Shonen variety!
          const airMixPool = allNonFinishers.filter((c) => !launchesDummySky(c));
          const preferAdaptedGrounded = Math.random() < 0.65 && groundedMids.length > 0;
          pushAdaptive(
            preferAdaptedGrounded ? groundedMids : airMixPool,
            airMixPool.length > 0 ? airMixPool : groundedMids,
            true,
          );
        } else {
          // Pre-launch grounded escalation
          pushAdaptive(groundedMids, groundedOpeners, false);
        }

        const justPicked = picked[picked.length - 1];
        if (justPicked) {
          if (opponentAirborne && !startsInSky(justPicked)) {
            usedGroundedWhileAirborne = true;
          }
          if (launchesDummySky(justPicked)) {
            opponentAirborne = true;
          } else if (spikesDummyDown(justPicked)) {
            opponentAirborne = false;
          }
        }
      }

      routeLabel = usedGroundedWhileAirborne ? 'Adaptive Air Mix' : 'Sky-Launch Flow';
    } else {
      // High-octane grounded mix-up flow (never accidentally drops into an un-followed launch)
      routeLabel = 'Grounded Flow';
      const safeGroundedPool = groundedMids.length > 0 ? groundedMids : allNonFinishers;
      pushAdaptive(groundedOpeners, safeGroundedPool, false);
      pushAdaptive(groundedMids, groundedOpeners, false);
      if (length === 5) {
        pushAdaptive(
          groundedHeavies.length > 0 ? groundedHeavies : safeGroundedPool,
          safeGroundedPool,
          false,
        );
      }
      pushAdaptive(
        groundedHeavies.length > 0 ? groundedHeavies : safeGroundedPool,
        safeGroundedPool,
        false,
      );
      pushAdaptive(
        groundedFinishers.length > 0 ? groundedFinishers : allFinishers,
        allFinishers,
        false,
      );
    }
  }

  const prefixes = TITLE_PREFIXES[weaponClass];
  const suffixes = TITLE_SUFFIXES[routeLabel];
  const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
  const suffix = suffixes[Math.floor(Math.random() * suffixes.length)];

  return {
    weaponClass,
    continuityMode,
    title: `${prefix} ${suffix}`,
    routeLabel,
    clipIds: picked.map((c) => c.id),
    clips: picked,
  };
}
