import { CombatClipSpec, LimbCode } from './combatRigSpec';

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
  title: string;
  routeLabel: 'Grounded Flow' | 'Sky-Launch Flow';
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
  return (clip.stageChoreography?.fighterPos?.[1] ?? 0) > 0.5;
}

function launchesDummySky(clip: CombatClipSpec): boolean {
  if (clip.stageChoreography?.dummyActions?.some((a) => a.action === 'launchSky')) return true;
  return clip.unityRole === 'launcher';
}

function spikesDummyDown(clip: CombatClipSpec): boolean {
  return Boolean(clip.stageChoreography?.dummyActions?.some((a) => a.action === 'spikeDown'));
}

function isFinisherClip(clip: CombatClipSpec): boolean {
  return (
    clip.unityRole === 'finisher' ||
    spikesDummyDown(clip) ||
    clip.id === 'quincy_05' ||
    clip.id === 'quincy_v05'
  );
}

function getClipStartStage(clip: CombatClipSpec): { pos: [number, number, number]; yaw: number } {
  const sc = clip.stageChoreography;
  return {
    pos: sc?.fighterPos ? [sc.fighterPos[0], sc.fighterPos[1], sc.fighterPos[2]] : [0, 0, 0],
    yaw: sc?.fighterYawDeg ?? 0,
  };
}

function getClipCancelStage(clip: CombatClipSpec): { pos: [number, number, number]; yaw: number } {
  const sc = clip.stageChoreography;
  let pos: [number, number, number] = sc?.fighterPos
    ? [sc.fighterPos[0], sc.fighterPos[1], sc.fighterPos[2]]
    : [0, 0, 0];
  let yaw = sc?.fighterYawDeg ?? 0;
  const cancelF = clip.cancel;

  if (sc?.teleportAtFrame !== undefined && sc.teleportToPos && cancelF >= sc.teleportAtFrame) {
    const dashLen = sc.dashFrames ?? 0;
    const u = dashLen > 0 ? Math.max(0, Math.min(1, (cancelF - sc.teleportAtFrame) / dashLen)) : 1;
    pos = [
      pos[0] + (sc.teleportToPos[0] - pos[0]) * u,
      pos[1] + (sc.teleportToPos[1] - pos[1]) * u,
      pos[2] + (sc.teleportToPos[2] - pos[2]) * u,
    ];
    if (sc.teleportToYawDeg !== undefined) {
      yaw = yaw + (sc.teleportToYawDeg - yaw) * u;
    }
  }
  if (
    sc?.secondTeleportAtFrame !== undefined &&
    sc.secondTeleportToPos &&
    cancelF >= sc.secondTeleportAtFrame
  ) {
    pos = [
      sc.secondTeleportToPos[0],
      sc.secondTeleportToPos[1],
      sc.secondTeleportToPos[2],
    ];
    if (sc.secondTeleportToYawDeg !== undefined) {
      yaw = sc.secondTeleportToYawDeg;
    }
  }
  return { pos, yaw };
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

  // 1. Direct authored chain pair gets a gentle natural harmony boost (not overwhelming, so combos still mix creatively!)
  if (cand.chainFrom?.clipId === prev.id) {
    w *= 1.55;
  } else if (!cand.chainFrom) {
    // Clips starting from canonical COMBAT_STANCE cross-fade super cleanly from any exit pose!
    w *= 1.35;
  }

  // 2. Stage-Position Proximity & Facing Alignment (prevents awkward cross-arena jumps!)
  const prevEnd = getClipCancelStage(prev);
  const candStart = getClipStartStage(cand);
  const distXZ = Math.hypot(candStart.pos[0] - prevEnd.pos[0], candStart.pos[2] - prevEnd.pos[2]);
  const distY = Math.abs(candStart.pos[1] - prevEnd.pos[1]);
  const yawDiff = shortestYawDeltaDeg(prevEnd.yaw, candStart.yaw);

  if (distY < 0.4) {
    // Same elevation plane: reward close footwork & coherent facing!
    if (distXZ < 0.55) w *= 2.4;
    else if (distXZ < 1.25) w *= 1.55;
    else if (distXZ > 2.2) w *= 0.45;

    if (yawDiff < 35) w *= 1.65;
    else if (yawDiff > 110) w *= 0.55;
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

  // 4. Cross-style mash-up bonus (encourages creative blends across style packs!)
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
): CombatClipSpec | null {
  const fresh = candidates.filter((c) => !usedIds.has(c.id));
  const pool = fresh.length > 0 ? fresh : candidates;
  if (pool.length === 0) return null;

  const weights = pool.map((c) => scoreTransitionFlow(prevClip, c, recentIds));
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

const TITLE_SUFFIXES: Record<'Grounded Flow' | 'Sky-Launch Flow', string[]> = {
  'Grounded Flow': ['Mix-Up', 'Rush', 'Breaker', 'Blitz', 'Assault'],
  'Sky-Launch Flow': ['Sky-Chain', 'Air-Burst', 'Ascension', 'Meteor Drop', 'Heaven-Fall'],
};

/**
 * Generates a physically & kinematically coherent Shonen combo drawn from the full
 * animation bank for the chosen weapon class (Hand-to-Hand, Sword, Archer, or Dual Guns).
 *
 * Uses kinetic flow scoring (stage-zone proximity, facing yaw alignment, opposite-limb
 * rhythm, and ground/air continuity) paired with real-time skeletal cross-fading in
 * CombatViewport3D so randomized combos flow just like hand-authored showcase strings!
 */
export function generateCoherentRandomCombo(
  allClips: CombatClipSpec[],
  weaponClass: RandomizerWeaponClass,
  length: 4 | 5 = 4,
  previousClipIds: string[] = [],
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

  const skyLaunchers = bank.filter((c) => !startsInSky(c) && launchesDummySky(c));
  const skyJuggles = bank.filter((c) => startsInSky(c) && !isFinisherClip(c));
  const skyFinishers = bank.filter((c) => startsInSky(c) && isFinisherClip(c));

  const canDoSkyRoute =
    skyLaunchers.length > 0 && skyJuggles.length > 0 && skyFinishers.length > 0;
  const canDoGroundedRoute = groundedFinishers.length > 0 && groundedMids.length >= 2;

  const useSkyRoute =
    canDoSkyRoute && (!canDoGroundedRoute || Math.random() < 0.48);

  const pushPick = (primary: CombatClipSpec[], fallback: CombatClipSpec[]) => {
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
    // 1. Grounded Opener
    pushPick(groundedOpeners, groundedMids);
    // 2. (5-hit only) Grounded Escalation / Mix-Up before launching skyward
    if (length === 5) {
      pushPick(groundedMids, groundedOpeners);
    }
    // 3. Sky Launcher (rockets dummy into the air!)
    pushPick(skyLaunchers, groundedHeavies);
    // 4. Aerial Juggle / Chase in the sky
    pushPick(skyJuggles, skyFinishers);
    // 5. Sky Meteor Finisher (spikes dummy back to the mat & lands!)
    pushPick(skyFinishers, bank.filter(isFinisherClip));
  } else {
    // Grounded Shonen Flow: Opener -> Mix-Up -> (Escalation) -> Heavy/Acrobatic -> Grounded Finisher
    pushPick(groundedOpeners, groundedMids);
    pushPick(groundedMids, groundedOpeners);
    if (length === 5) {
      pushPick(
        groundedHeavies.length > 0 ? groundedHeavies : groundedMids,
        groundedMids,
      );
    }
    pushPick(
      groundedHeavies.length > 0 ? groundedHeavies : groundedMids,
      groundedMids,
    );
    pushPick(groundedFinishers, bank.filter(isFinisherClip));
  }

  const routeLabel: 'Grounded Flow' | 'Sky-Launch Flow' = useSkyRoute
    ? 'Sky-Launch Flow'
    : 'Grounded Flow';
  const prefixes = TITLE_PREFIXES[weaponClass];
  const suffixes = TITLE_SUFFIXES[routeLabel];
  const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
  const suffix = suffixes[Math.floor(Math.random() * suffixes.length)];

  return {
    weaponClass,
    title: `${prefix} ${suffix}`,
    routeLabel,
    clipIds: picked.map((c) => c.id),
    clips: picked,
  };
}
