import { CombatClipSpec } from './combatRigSpec';
import { RandomizerWeaponClass } from './comboRandomizer';

export type BurstClashType =
  | 'fistClash'
  | 'bladeLock'
  | 'kiCatch'
  | 'arrowSlice'
  | 'bulletSlice'
  | 'projectileClash'
  | 'gunFuWeave';

export type BurstFighterStance =
  | 'attack'
  | 'bowShieldParry'
  | 'bowMeleeBash'
  | 'hirenkyakuKite'
  | 'gunKataWeave'
  | 'rangedStrafe';

export interface BurstZoneExchangeRound {
  /** Short evocative Shonen choreography beat label */
  label: string;
  /** Clip ID executed by Fighter A (Hero) */
  clipAId: string;
  /** Clip ID executed by Fighter B (Rival) */
  clipBId: string;
  /** Tactical stance/motion override for Fighter A (e.g., Quincy Bow-Shield Parry or Gun-Kata Weave!) */
  stanceA?: BurstFighterStance;
  /** Tactical stance/motion override for Fighter B */
  stanceB?: BurstFighterStance;
  /** Dynamic stage offset for Fighter A relative to duel center [x, y, z] (meters) */
  offsetA: [number, number, number];
  /** Dynamic stage offset for Fighter B relative to duel center [x, y, z] (meters) */
  offsetB: [number, number, number];
  /** Optional arena yaw orbit angle (degrees) for Shunpo flash-step encirclements! */
  arenaOrbitDeg?: number;
  /** Visual/audio clash archetype at the moment of impact/deflection */
  clashType: BurstClashType;
  /** Normalized progress (0..1) within this round when clash sparks & deflections explode */
  clashAtNorm: number;
  /** Playback tempo multiplier inside hyperspace Burst Zone (1.15 - 1.55) */
  speedMult: number;
  /** True if Fighter A / B flash-step vanish into this round */
  flashStepEntry?: boolean;
  /** Optional mid-air projectile volley fired across the duel gap */
  firesProjectileA?: boolean;
  firesProjectileB?: boolean;
  /** True if the opposing fighter visibly deflects/ricochets incoming projectiles */
  deflectsProjectile?: 'A' | 'B' | 'both';
}

export interface BurstZoneFinisherSpec {
  clipId: string;
  title: string;
  tagline: string;
  /** How the defeated rival reacts physically when hit by the finisher */
  loserReaction: 'knockbackSpin' | 'skyLaunchDrop' | 'shatterKneel';
  /** Distance winner warps to when landing the decisive blow */
  winnerStrikeDistM: number;
}

export interface BurstZoneMatchupSpec {
  id: string;
  title: string;
  subtitle: string;
  weaponA: RandomizerWeaponClass;
  weaponB: RandomizerWeaponClass;
  /** Color theme accents for Hyperspace speedlines & clash bursts */
  colorAHex: number;
  colorBHex: number;
  /** Base separation distance between Hero (-Z/2) and Rival (+Z/2) */
  engagementDistM: number;
  /** Vertical height where central clash shockwaves erupt */
  clashHeightM: number;
  /** Simultaneous collision intro clip IDs [Hero, Rival] */
  introClipIds: [string, string];
  /** Optional intro stance overrides (e.g., Quincy blocking first slash with Bow-Shield!) */
  introStanceA?: BurstFighterStance;
  introStanceB?: BurstFighterStance;
  introClashType: BurstClashType;
  /** 4 bespoke, escalating Shonen hyperspace clash rounds! */
  rounds: BurstZoneExchangeRound[];
  /** Signature finisher when Fighter A (Hero) wins the tug-of-war */
  finisherA: BurstZoneFinisherSpec;
  /** Signature finisher when Fighter B (Rival) wins the tug-of-war */
  finisherB: BurstZoneFinisherSpec;
}

/**
 * Resolves any clip ID cleanly against the master 138-clip library, with a guaranteed
 * safe fallback within the same weapon class so no matchup can ever fail to load.
 */
export function resolveMatchupClip(
  allClips: CombatClipSpec[],
  preferredId: string,
  weaponClass: RandomizerWeaponClass,
): CombatClipSpec {
  const exact = allClips.find((c) => c.id === preferredId);
  if (exact) return exact;
  const fallback = allClips.find((c) => {
    if (c.isLoop) return false;
    if (weaponClass === 'pistols') return c.weaponMode === 'dualPistols' || c.category === 'gunslinger';
    if (weaponClass === 'bow') return c.weaponMode === 'reishiBow' || c.category === 'quincy';
    if (weaponClass === 'sword') return c.weaponMode === 'katana' || c.category === 'soulreaper';
    return !c.weaponMode || c.weaponMode === 'unarmed';
  });
  return fallback ?? allClips[0];
}

/**
 * 10 Bespoke, Hand-Choreographed Shonen Burst Zone Matchups covering EVERY unique
 * unordered pairing of Hand-to-Hand, Sword, Quincy Bow, and Dual Guns!
 */
export const CANONICAL_BURST_MATCHUPS: BurstZoneMatchupSpec[] = [
  // 1. HAND-TO-HAND vs HAND-TO-HAND — Classic DBZ Budokai Godspeed Fist Clash!
  {
    id: 'h2h_vs_h2h',
    title: 'Godspeed Fist Barrage',
    subtitle: 'DBZ Budokai Supersonic Blow Exchange & Meteor Uppercut Deadlock',
    weaponA: 'h2h',
    weaponB: 'h2h',
    colorAHex: 0xf97316,
    colorBHex: 0xf43f5e,
    engagementDistM: 1.18,
    clashHeightM: 1.28,
    introClipIds: ['zclassic_02', 'blitz_01'],
    introClashType: 'fistClash',
    rounds: [
      {
        label: 'Supersonic Fist Collision',
        clipAId: 'zclassic_01',
        clipBId: 'blitz_01',
        offsetA: [0, 0, -0.58],
        offsetB: [0, 0, 0.58],
        arenaOrbitDeg: 0,
        clashType: 'fistClash',
        clashAtNorm: 0.44,
        speedMult: 1.45,
      },
      {
        label: 'Spinning Crescent Leg-Lock',
        clipAId: 'zclassic_05',
        clipBId: 'blitz_04',
        offsetA: [0, 0.08, -0.64],
        offsetB: [0, 0.08, 0.64],
        arenaOrbitDeg: 42,
        clashType: 'fistClash',
        clashAtNorm: 0.5,
        speedMult: 1.38,
        flashStepEntry: true,
      },
      {
        label: 'Shunpo Midair Sky-Exchange',
        clipAId: 'warp_h2h_03',
        clipBId: 'warp_h2h_04',
        offsetA: [0, 1.35, -0.62],
        offsetB: [0, 1.35, 0.62],
        arenaOrbitDeg: 118,
        clashType: 'kiCatch',
        clashAtNorm: 0.48,
        speedMult: 1.35,
        flashStepEntry: true,
      },
      {
        label: 'Dragon Aura Knuckle Deadlock',
        clipAId: 'aura_h2h_03',
        clipBId: 'thunder_h2h_03',
        offsetA: [0, 0.15, -0.56],
        offsetB: [0, 0.15, 0.56],
        arenaOrbitDeg: 195,
        clashType: 'fistClash',
        clashAtNorm: 0.46,
        speedMult: 1.5,
        flashStepEntry: true,
      },
    ],
    finisherA: {
      clipId: 'aura_h2h_05',
      title: 'Godspeed Dragon Ascension',
      tagline: 'Breaks the deadlock with a supersonic gut-buster & cold aura pose',
      loserReaction: 'skyLaunchDrop',
      winnerStrikeDistM: 1.1,
    },
    finisherB: {
      clipId: 'thunder_h2h_05',
      title: 'Thunder Emperor Meteor Break',
      tagline: 'Shatters guard with a lightning sledgehammer knockback',
      loserReaction: 'knockbackSpin',
      winnerStrikeDistM: 1.1,
    },
  },

  // 2. SWORD vs SWORD — Tsubazeriai Bankai Steel Tempest!
  {
    id: 'sword_vs_sword',
    title: 'Tsubazeriai Bankai Tempest',
    subtitle: 'Blazing Steel-on-Steel Blade Locks & Zero-Frame Iaido Flash-Steps',
    weaponA: 'sword',
    weaponB: 'sword',
    colorAHex: 0x38bdf8,
    colorBHex: 0xf43f5e,
    engagementDistM: 1.46,
    clashHeightM: 1.35,
    introClipIds: ['bleach_01', 'aura_swd_01'],
    introClashType: 'bladeLock',
    rounds: [
      {
        label: 'Tsubazeriai Crossed-Blade Sparks',
        clipAId: 'bleach_02',
        clipBId: 'crimson_swd_02',
        offsetA: [0, 0, -0.72],
        offsetB: [0, 0, 0.72],
        arenaOrbitDeg: 0,
        clashType: 'bladeLock',
        clashAtNorm: 0.45,
        speedMult: 1.4,
      },
      {
        label: '360° Cyclone Steel Deflection',
        clipAId: 'cyclone_swd_02',
        clipBId: 'cyclone_swd_03',
        offsetA: [0, 0.05, -0.76],
        offsetB: [0, 0.05, 0.76],
        arenaOrbitDeg: 58,
        clashType: 'bladeLock',
        clashAtNorm: 0.5,
        speedMult: 1.35,
        flashStepEntry: true,
      },
      {
        label: 'Sky-Reaper Midair Getsuga Clash',
        clipAId: 'warp_swd_03',
        clipBId: 'warp_swd_v03',
        offsetA: [0, 1.45, -0.74],
        offsetB: [0, 1.45, 0.74],
        arenaOrbitDeg: 135,
        clashType: 'bladeLock',
        clashAtNorm: 0.48,
        speedMult: 1.32,
        flashStepEntry: true,
      },
      {
        label: 'Void-Blink Iaido Pass-Through',
        clipAId: 'aura_swd_04',
        clipBId: 'crimson_swd_04',
        offsetA: [0, 0, -0.68],
        offsetB: [0, 0, 0.68],
        arenaOrbitDeg: 225,
        clashType: 'bladeLock',
        clashAtNorm: 0.42,
        speedMult: 1.48,
        flashStepEntry: true,
      },
    ],
    finisherA: {
      clipId: 'aura_swd_05',
      title: 'Celestial Bankai Execution',
      tagline: 'Splits the blade lock into a crimson cross-cut & cold Chiburi sheathe',
      loserReaction: 'shatterKneel',
      winnerStrikeDistM: 1.32,
    },
    finisherB: {
      clipId: 'crimson_swd_05',
      title: 'Crimson Moon Severance',
      tagline: 'Overpowers the steel deadlock with a blinding eclipse crescent',
      loserReaction: 'knockbackSpin',
      winnerStrikeDistM: 1.32,
    },
  },

  // 3. SWORD vs HAND-TO-HAND — Bare-Handed Ki Blade-Catch & Iron Fist vs Steel!
  {
    id: 'sword_vs_h2h',
    title: 'Divine Blade vs Iron Ki Fist',
    subtitle: 'Bare-Handed Blade Catches, Spinning Deflections & Flash-Step Counters',
    weaponA: 'sword',
    weaponB: 'h2h',
    colorAHex: 0x38bdf8,
    colorBHex: 0xf97316,
    engagementDistM: 1.32,
    clashHeightM: 1.32,
    introClipIds: ['bleach_01', 'heavy_01'],
    introClashType: 'kiCatch',
    rounds: [
      {
        label: 'Bare-Handed Ki Palm Blade-Catch',
        clipAId: 'aura_swd_02',
        clipBId: 'aura_h2h_02',
        offsetA: [0, 0, -0.66],
        offsetB: [0, 0, 0.66],
        arenaOrbitDeg: 0,
        clashType: 'kiCatch',
        clashAtNorm: 0.45,
        speedMult: 1.36,
      },
      {
        label: 'Cyclone Katana vs Lotus Tornado Kick',
        clipAId: 'cyclone_swd_02',
        clipBId: 'lotus_h2h_03',
        offsetA: [0, 0.1, -0.7],
        offsetB: [0, 0.1, 0.7],
        arenaOrbitDeg: 65,
        clashType: 'bladeLock',
        clashAtNorm: 0.5,
        speedMult: 1.4,
        flashStepEntry: true,
      },
      {
        label: 'Sky Shunpo Slash vs Meteor Axe-Kick',
        clipAId: 'warp_swd_04',
        clipBId: 'warp_h2h_04',
        offsetA: [0, 1.35, -0.68],
        offsetB: [0, 1.35, 0.68],
        arenaOrbitDeg: 145,
        clashType: 'kiCatch',
        clashAtNorm: 0.48,
        speedMult: 1.34,
        flashStepEntry: true,
      },
      {
        label: 'Zero-Frame Iaido vs Dragon Uppercut',
        clipAId: 'crimson_swd_03',
        clipBId: 'thunder_h2h_04',
        offsetA: [0, 0, -0.64],
        offsetB: [0, 0, 0.64],
        arenaOrbitDeg: 215,
        clashType: 'bladeLock',
        clashAtNorm: 0.46,
        speedMult: 1.45,
        flashStepEntry: true,
      },
    ],
    finisherA: {
      clipId: 'cyclone_swd_05',
      title: 'Tempest Crescent Sever',
      tagline: 'Slices through the ki guard with a 360° Getsuga storm & cold sheathe',
      loserReaction: 'shatterKneel',
      winnerStrikeDistM: 1.28,
    },
    finisherB: {
      clipId: 'lotus_h2h_05',
      title: 'Hidden Lotus Blade-Breaker',
      tagline: 'Redirects the steel edge & launches the swordsman skyward',
      loserReaction: 'skyLaunchDrop',
      winnerStrikeDistM: 1.12,
    },
  },

  // 4. QUINCY BOW vs SWORD — Defensive Reishi Bow-Shield Parries, Bow-Limb Ripostes & Hirenkyaku Kite!
  {
    id: 'bow_vs_sword',
    title: 'Reishi Bow-Shield vs Shinigami Steel',
    subtitle: 'Defensive Blut Vene Bow-Shield Parries, Bow-Limb Ripostes & Hirenkyaku Kite Volleys',
    weaponA: 'bow',
    weaponB: 'sword',
    colorAHex: 0x22d3ee,
    colorBHex: 0xf43f5e,
    engagementDistM: 1.56,
    clashHeightM: 1.32,
    introClipIds: ['special_guard', 'bleach_02'],
    introStanceA: 'bowShieldParry',
    introClashType: 'bladeLock',
    rounds: [
      {
        label: 'Reishi Bow-Shield Blade Deflection',
        clipAId: 'special_guard',
        clipBId: 'bleach_03',
        stanceA: 'bowShieldParry',
        offsetA: [0, 0, -0.78],
        offsetB: [0, 0, 0.72],
        arenaOrbitDeg: 0,
        clashType: 'bladeLock',
        clashAtNorm: 0.44,
        speedMult: 1.32,
      },
      {
        label: 'Bow-Limb Riposte Shove & Counter',
        clipAId: 'special_guard',
        clipBId: 'aura_swd_03',
        stanceA: 'bowMeleeBash',
        offsetA: [0, 0, -0.82],
        offsetB: [0, 0, 0.78],
        arenaOrbitDeg: 58,
        clashType: 'bladeLock',
        clashAtNorm: 0.46,
        speedMult: 1.36,
        flashStepEntry: true,
      },
      {
        label: 'Hirenkyaku Sky-Kite Volley vs Blade Slice',
        clipAId: 'quincy_04',
        clipBId: 'cyclone_swd_04',
        stanceA: 'hirenkyakuKite',
        offsetA: [0, 1.35, -2.55],
        offsetB: [0, 0.9, 1.45],
        arenaOrbitDeg: 138,
        clashType: 'arrowSlice',
        clashAtNorm: 0.5,
        speedMult: 1.3,
        flashStepEntry: true,
        firesProjectileA: true,
        deflectsProjectile: 'B',
      },
      {
        label: 'Blut Vene Bow-Shield vs Bankai Cleave',
        clipAId: 'special_guard',
        clipBId: 'crimson_swd_04',
        stanceA: 'bowShieldParry',
        offsetA: [0, 0, -0.74],
        offsetB: [0, 0, 0.72],
        arenaOrbitDeg: 215,
        clashType: 'bladeLock',
        clashAtNorm: 0.46,
        speedMult: 1.38,
        flashStepEntry: true,
      },
    ],
    finisherA: {
      clipId: 'quincy_05',
      title: 'Blut Vene Repulse → Licht Regen',
      tagline: 'Blasts the swordsman back off the bow-shield, blinks to range & rains sacred Reishi',
      loserReaction: 'shatterKneel',
      winnerStrikeDistM: 3.4,
    },
    finisherB: {
      clipId: 'warp_swd_05',
      title: 'Shield-Splitting Void Shunpo',
      tagline: 'Cracks the Reishi barrier wide open, blinks behind & delivers a lethal cross-cut',
      loserReaction: 'knockbackSpin',
      winnerStrikeDistM: 1.25,
    },
  },

  // 5. SWORD vs DUAL GUNS — Bullet-Slicing Katana Blur vs Matrix Slip-Weave Gun-Kata!
  {
    id: 'sword_vs_pistols',
    title: 'Blade Blur vs Matrix Gun-Kata',
    subtitle: 'Slip-Weave Counterfire, Cartwheel Strafes & Bullet-Slicing Spark Walls',
    weaponA: 'sword',
    weaponB: 'pistols',
    colorAHex: 0x38bdf8,
    colorBHex: 0xf97316,
    engagementDistM: 2.35,
    clashHeightM: 1.32,
    introClipIds: ['aura_swd_01', 'gun_01'],
    introStanceB: 'gunKataWeave',
    introClashType: 'bulletSlice',
    rounds: [
      {
        label: 'Matrix Slip-Weave & Point-Blank Counter',
        clipAId: 'bleach_02',
        clipBId: 'gun_02',
        stanceB: 'gunKataWeave',
        offsetA: [0, 0, -1.05],
        offsetB: [0, 0, 1.25],
        arenaOrbitDeg: 0,
        clashType: 'bulletSlice',
        clashAtNorm: 0.44,
        speedMult: 1.38,
        firesProjectileB: true,
        deflectsProjectile: 'A',
      },
      {
        label: 'Katana Lunge vs Cartwheel Strafe-Fire',
        clipAId: 'crimson_swd_02',
        clipBId: 'gun_a02',
        stanceB: 'rangedStrafe',
        offsetA: [0, 0, -1.0],
        offsetB: [0, 0.1, 1.85],
        arenaOrbitDeg: 62,
        clashType: 'bulletSlice',
        clashAtNorm: 0.48,
        speedMult: 1.34,
        flashStepEntry: true,
        firesProjectileB: true,
        deflectsProjectile: 'A',
      },
      {
        label: 'Sky Crescent vs Upside-Down Zero-G Salvo',
        clipAId: 'warp_swd_03',
        clipBId: 'gun_a01',
        offsetA: [0, 1.0, -1.15],
        offsetB: [0, 1.15, 1.65],
        arenaOrbitDeg: 138,
        clashType: 'bulletSlice',
        clashAtNorm: 0.5,
        speedMult: 1.32,
        flashStepEntry: true,
        firesProjectileB: true,
        deflectsProjectile: 'A',
      },
      {
        label: 'Cyclone Parry vs Backflip Weave-Fire',
        clipAId: 'cyclone_swd_03',
        clipBId: 'gun_a03',
        stanceB: 'gunKataWeave',
        offsetA: [0, 0, -1.05],
        offsetB: [0, 0, 1.75],
        arenaOrbitDeg: 220,
        clashType: 'bulletSlice',
        clashAtNorm: 0.46,
        speedMult: 1.42,
        flashStepEntry: true,
        firesProjectileB: true,
        deflectsProjectile: 'A',
      },
    ],
    finisherA: {
      clipId: 'aura_swd_05',
      title: 'Bullet-Splitting Zero-Frame Iaido',
      tagline: 'Cleaves the weaving tracer barrage clean through & sheathes in cold silence',
      loserReaction: 'shatterKneel',
      winnerStrikeDistM: 1.25,
    },
    finisherB: {
      clipId: 'gun_a04',
      title: 'Zero-G Backflip Twin-Cero Execution',
      tagline: 'Vaults clean over the final slash & unleashes twin spirit cannons mid-air',
      loserReaction: 'knockbackSpin',
      winnerStrikeDistM: 2.5,
    },
  },

  // 6. DUAL GUNS vs HAND-TO-HAND — Matrix Slip-Weave Gun-Fu vs Godspeed Taijutsu!
  {
    id: 'pistols_vs_h2h',
    title: 'Matrix Gun-Kata vs Godspeed Fist',
    subtitle: 'Fluid Slip-Weaving, Backflip Space-Creation & Point-Blank Countershots',
    weaponA: 'pistols',
    weaponB: 'h2h',
    colorAHex: 0xf97316,
    colorBHex: 0x38bdf8,
    engagementDistM: 2.15,
    clashHeightM: 1.3,
    introClipIds: ['gun_01', 'zclassic_02'],
    introStanceA: 'gunKataWeave',
    introClashType: 'gunFuWeave',
    rounds: [
      {
        label: 'Matrix Head-Slip & Point-Blank Snap-Fire',
        clipAId: 'gun_b01',
        clipBId: 'blitz_02',
        stanceA: 'gunKataWeave',
        offsetA: [0, 0, -1.15],
        offsetB: [0, 0, 0.92],
        arenaOrbitDeg: 0,
        clashType: 'gunFuWeave',
        clashAtNorm: 0.44,
        speedMult: 1.38,
        firesProjectileA: true,
        deflectsProjectile: 'B',
      },
      {
        label: 'Backflip Space-Creation vs Dash-In Kick',
        clipAId: 'gun_a03',
        clipBId: 'lotus_h2h_02',
        stanceA: 'rangedStrafe',
        offsetA: [0, 0.1, -1.8],
        offsetB: [0, 0.1, 0.9],
        arenaOrbitDeg: 58,
        clashType: 'gunFuWeave',
        clashAtNorm: 0.48,
        speedMult: 1.36,
        flashStepEntry: true,
        firesProjectileA: true,
        deflectsProjectile: 'B',
      },
      {
        label: 'Upside-Down Jump Fire vs Sky Chase',
        clipAId: 'gun_a01',
        clipBId: 'warp_h2h_03',
        offsetA: [0, 1.2, -1.55],
        offsetB: [0, 1.2, 0.95],
        arenaOrbitDeg: 132,
        clashType: 'kiCatch',
        clashAtNorm: 0.5,
        speedMult: 1.34,
        flashStepEntry: true,
        firesProjectileA: true,
        deflectsProjectile: 'B',
      },
      {
        label: 'Cartwheel Weave-Fire vs Thunder Rush',
        clipAId: 'gun_a02',
        clipBId: 'thunder_h2h_03',
        stanceA: 'gunKataWeave',
        offsetA: [0, 0, -1.45],
        offsetB: [0, 0, 0.92],
        arenaOrbitDeg: 210,
        clashType: 'gunFuWeave',
        clashAtNorm: 0.46,
        speedMult: 1.42,
        flashStepEntry: true,
        firesProjectileA: true,
        deflectsProjectile: 'B',
      },
    ],
    finisherA: {
      clipId: 'gun_05',
      title: 'Coyote Fang Over-Shoulder Execution',
      tagline: 'Slips past the final fist, creates space & lands a twin-cannon smoke-blow finish',
      loserReaction: 'knockbackSpin',
      winnerStrikeDistM: 2.35,
    },
    finisherB: {
      clipId: 'warp_h2h_05',
      title: 'Instant Transmission Guard-Shatter',
      tagline: 'Reads the weave, blinks inside the muzzle arc & delivers a sky-splitting meteor slam',
      loserReaction: 'skyLaunchDrop',
      winnerStrikeDistM: 1.08,
    },
  },

  // 7. QUINCY BOW vs DUAL GUNS — Long-Range Reishi vs Silver Desperado Strafing Duel!
  {
    id: 'bow_vs_pistols',
    title: 'Sacred Reishi vs Silver Desperado',
    subtitle: 'Long-Range Arrow-vs-Bullet Intercepts, Hirenkyaku Flanks & Cartwheel Strafes',
    weaponA: 'bow',
    weaponB: 'pistols',
    colorAHex: 0x38bdf8,
    colorBHex: 0xf97316,
    engagementDistM: 4.5,
    clashHeightM: 1.4,
    introClipIds: ['quincy_01', 'gun_01'],
    introStanceA: 'rangedStrafe',
    introStanceB: 'rangedStrafe',
    introClashType: 'projectileClash',
    rounds: [
      {
        label: 'Long-Range Arrow & Tracer Midair Collision',
        clipAId: 'quincy_02',
        clipBId: 'gun_02',
        stanceA: 'rangedStrafe',
        stanceB: 'rangedStrafe',
        offsetA: [0, 0, -2.25],
        offsetB: [0, 0, 2.25],
        arenaOrbitDeg: 0,
        clashType: 'projectileClash',
        clashAtNorm: 0.46,
        speedMult: 1.38,
        firesProjectileA: true,
        firesProjectileB: true,
        deflectsProjectile: 'both',
      },
      {
        label: 'Triple-Fan Spread vs Cartwheel Gun-Kata',
        clipAId: 'quincy_03',
        clipBId: 'gun_a02',
        stanceA: 'rangedStrafe',
        stanceB: 'rangedStrafe',
        offsetA: [0, 0.15, -2.35],
        offsetB: [0, 0.1, 2.2],
        arenaOrbitDeg: 48,
        clashType: 'projectileClash',
        clashAtNorm: 0.48,
        speedMult: 1.34,
        flashStepEntry: true,
        firesProjectileA: true,
        firesProjectileB: true,
        deflectsProjectile: 'both',
      },
      {
        label: 'Hirenkyaku Sky-Snipe vs Upside-Down Salvo',
        clipAId: 'quincy_v03',
        clipBId: 'gun_a01',
        stanceA: 'hirenkyakuKite',
        offsetA: [0, 1.35, -2.3],
        offsetB: [0, 1.25, 2.15],
        arenaOrbitDeg: 125,
        clashType: 'projectileClash',
        clashAtNorm: 0.5,
        speedMult: 1.32,
        flashStepEntry: true,
        firesProjectileA: true,
        firesProjectileB: true,
        deflectsProjectile: 'both',
      },
      {
        label: 'Heilig Mega-Lance vs Twin Spirit-Cero Clash',
        clipAId: 'quincy_b05',
        clipBId: 'gun_v04',
        stanceA: 'rangedStrafe',
        stanceB: 'rangedStrafe',
        offsetA: [0, 0.1, -2.2],
        offsetB: [0, 0.1, 2.2],
        arenaOrbitDeg: 205,
        clashType: 'projectileClash',
        clashAtNorm: 0.46,
        speedMult: 1.4,
        flashStepEntry: true,
        firesProjectileA: true,
        firesProjectileB: true,
        deflectsProjectile: 'both',
      },
    ],
    finisherA: {
      clipId: 'quincy_v05',
      title: 'Sternritter Heilig Pierce',
      tagline: 'Overwhelms the tracer storm from sovereign range with a violet spirit mega-lance',
      loserReaction: 'knockbackSpin',
      winnerStrikeDistM: 3.6,
    },
    finisherB: {
      clipId: 'gun_v05',
      title: 'Phantom Desperado Twin-Cero',
      tagline: 'Weaves past the final arrow & shatters the Reishi barrier with twin cannons',
      loserReaction: 'knockbackSpin',
      winnerStrikeDistM: 3.1,
    },
  },

  // 8. QUINCY BOW vs HAND-TO-HAND — Defensive Reishi Bow-Shield Bastion vs Godspeed Brawler!
  {
    id: 'bow_vs_h2h',
    title: 'Reishi Bastion vs Godspeed Rush',
    subtitle: 'Blut Vene Bow-Shield Guard, Bow-Limb Parries & Hirenkyaku Escape Volleys',
    weaponA: 'bow',
    weaponB: 'h2h',
    colorAHex: 0x38bdf8,
    colorBHex: 0xf97316,
    engagementDistM: 1.5,
    clashHeightM: 1.3,
    introClipIds: ['special_guard', 'aura_h2h_01'],
    introStanceA: 'bowShieldParry',
    introClashType: 'kiCatch',
    rounds: [
      {
        label: 'Reishi Bow-Shield vs Supersonic Fist Rush',
        clipAId: 'special_guard',
        clipBId: 'zclassic_03',
        stanceA: 'bowShieldParry',
        offsetA: [0, 0, -0.74],
        offsetB: [0, 0, 0.7],
        arenaOrbitDeg: 0,
        clashType: 'kiCatch',
        clashAtNorm: 0.45,
        speedMult: 1.34,
      },
      {
        label: 'Bow-Limb Guard-Shove & Riposte Counter',
        clipAId: 'special_guard',
        clipBId: 'aura_h2h_03',
        stanceA: 'bowMeleeBash',
        offsetA: [0, 0, -0.82],
        offsetB: [0, 0, 0.76],
        arenaOrbitDeg: 60,
        clashType: 'kiCatch',
        clashAtNorm: 0.48,
        speedMult: 1.36,
        flashStepEntry: true,
      },
      {
        label: 'Hirenkyaku Sky-Kite vs Arrow-Breaking Rush',
        clipAId: 'quincy_04',
        clipBId: 'warp_h2h_v03',
        stanceA: 'hirenkyakuKite',
        offsetA: [0, 1.35, -2.5],
        offsetB: [0, 1.15, 1.4],
        arenaOrbitDeg: 140,
        clashType: 'kiCatch',
        clashAtNorm: 0.5,
        speedMult: 1.32,
        flashStepEntry: true,
        firesProjectileA: true,
        deflectsProjectile: 'B',
      },
      {
        label: 'Blut Vene Bow-Shield vs Thunder Dragon Palm',
        clipAId: 'special_guard',
        clipBId: 'thunder_h2h_04',
        stanceA: 'bowShieldParry',
        offsetA: [0, 0, -0.72],
        offsetB: [0, 0, 0.68],
        arenaOrbitDeg: 215,
        clashType: 'kiCatch',
        clashAtNorm: 0.46,
        speedMult: 1.38,
        flashStepEntry: true,
      },
    ],
    finisherA: {
      clipId: 'quincy_05',
      title: 'Shield Repulse → Licht Regen Pillar',
      tagline: 'Parries the brawler away, Hirenkyaku-blinks to range & pins them under sacred spears',
      loserReaction: 'shatterKneel',
      winnerStrikeDistM: 3.4,
    },
    finisherB: {
      clipId: 'aura_h2h_05',
      title: 'Supersonic Shield-Break Ascension',
      tagline: 'Shatters straight through the Reishi bow-shield with an explosive dragon impact',
      loserReaction: 'skyLaunchDrop',
      winnerStrikeDistM: 1.1,
    },
  },

  // 9. QUINCY BOW vs QUINCY BOW — High-Speed Long-Range Sternritter Sky-Duel!
  {
    id: 'bow_vs_bow',
    title: 'Sternritter Reishi Sky-Duel',
    subtitle: 'Long-Range Spirit-Arrow Intercepts, Hirenkyaku Flanks & Heilig Beam Clashes',
    weaponA: 'bow',
    weaponB: 'bow',
    colorAHex: 0x38bdf8,
    colorBHex: 0xa855f7,
    engagementDistM: 4.8,
    clashHeightM: 1.42,
    introClipIds: ['quincy_01', 'quincy_v01'],
    introStanceA: 'rangedStrafe',
    introStanceB: 'rangedStrafe',
    introClashType: 'projectileClash',
    rounds: [
      {
        label: 'Twin Heilig Pfeil Cross-Collision',
        clipAId: 'quincy_02',
        clipBId: 'quincy_v02',
        stanceA: 'rangedStrafe',
        stanceB: 'rangedStrafe',
        offsetA: [0, 0, -2.4],
        offsetB: [0, 0, 2.4],
        arenaOrbitDeg: 0,
        clashType: 'projectileClash',
        clashAtNorm: 0.45,
        speedMult: 1.36,
        firesProjectileA: true,
        firesProjectileB: true,
        deflectsProjectile: 'both',
      },
      {
        label: 'Hirenkyaku Rapid-Stream Flank Exchange',
        clipAId: 'quincy_b03',
        clipBId: 'quincy_03',
        stanceA: 'rangedStrafe',
        stanceB: 'rangedStrafe',
        offsetA: [0, 0.2, -2.35],
        offsetB: [0, 0.2, 2.35],
        arenaOrbitDeg: 55,
        clashType: 'projectileClash',
        clashAtNorm: 0.48,
        speedMult: 1.38,
        flashStepEntry: true,
        firesProjectileA: true,
        firesProjectileB: true,
        deflectsProjectile: 'both',
      },
      {
        label: 'High-Altitude Sky-Rain Counter-Volley',
        clipAId: 'quincy_04',
        clipBId: 'quincy_v04',
        stanceA: 'hirenkyakuKite',
        stanceB: 'hirenkyakuKite',
        offsetA: [0, 1.45, -2.45],
        offsetB: [0, 1.45, 2.45],
        arenaOrbitDeg: 135,
        clashType: 'projectileClash',
        clashAtNorm: 0.5,
        speedMult: 1.32,
        flashStepEntry: true,
        firesProjectileA: true,
        firesProjectileB: true,
        deflectsProjectile: 'both',
      },
      {
        label: 'Sovereign Heilig Mega-Cannon Deadlock',
        clipAId: 'quincy_h03',
        clipBId: 'quincy_h04',
        stanceA: 'rangedStrafe',
        stanceB: 'rangedStrafe',
        offsetA: [0, 0.1, -2.35],
        offsetB: [0, 0.1, 2.35],
        arenaOrbitDeg: 215,
        clashType: 'projectileClash',
        clashAtNorm: 0.46,
        speedMult: 1.4,
        flashStepEntry: true,
        firesProjectileA: true,
        firesProjectileB: true,
        deflectsProjectile: 'both',
      },
    ],
    finisherA: {
      clipId: 'quincy_05',
      title: 'Sovereign Licht Regen',
      tagline: 'Cleaves the mirror beam & blankets the sky in sacred cyan arrows',
      loserReaction: 'shatterKneel',
      winnerStrikeDistM: 3.8,
    },
    finisherB: {
      clipId: 'quincy_v05',
      title: 'Violet Sternritter Lance',
      tagline: 'Pierces straight through the clash vortex with overwhelming Reishi pressure',
      loserReaction: 'knockbackSpin',
      winnerStrikeDistM: 3.8,
    },
  },

  // 10. DUAL GUNS vs DUAL GUNS — Zero-G Equilibrium Gun-Kata Mirror Duel!
  {
    id: 'pistols_vs_pistols',
    title: 'Zero-G Equilibrium Gun-Kata',
    subtitle: '4-Barrel Bullet Collisions, Synchronized Cartwheels & Matrix Weave Salvos',
    weaponA: 'pistols',
    weaponB: 'pistols',
    colorAHex: 0xf97316,
    colorBHex: 0x38bdf8,
    engagementDistM: 3.5,
    clashHeightM: 1.36,
    introClipIds: ['gun_01', 'gun_v01'],
    introStanceA: 'gunKataWeave',
    introStanceB: 'gunKataWeave',
    introClashType: 'projectileClash',
    rounds: [
      {
        label: 'Four-Muzzle Matrix Weave Ignition',
        clipAId: 'gun_02',
        clipBId: 'gun_v02',
        stanceA: 'gunKataWeave',
        stanceB: 'gunKataWeave',
        offsetA: [0, 0, -1.75],
        offsetB: [0, 0, 1.75],
        arenaOrbitDeg: 0,
        clashType: 'projectileClash',
        clashAtNorm: 0.44,
        speedMult: 1.4,
        firesProjectileA: true,
        firesProjectileB: true,
        deflectsProjectile: 'both',
      },
      {
        label: 'Opposing Cartwheel Strafe-Fire',
        clipAId: 'gun_a02',
        clipBId: 'gun_a03',
        stanceA: 'rangedStrafe',
        stanceB: 'rangedStrafe',
        offsetA: [0, 0.1, -1.85],
        offsetB: [0, 0.1, 1.85],
        arenaOrbitDeg: 64,
        clashType: 'projectileClash',
        clashAtNorm: 0.48,
        speedMult: 1.36,
        flashStepEntry: true,
        firesProjectileA: true,
        firesProjectileB: true,
        deflectsProjectile: 'both',
      },
      {
        label: 'Inverted Zero-G Jump Mirror Salvo',
        clipAId: 'gun_a01',
        clipBId: 'gun_a01',
        offsetA: [0, 1.25, -1.75],
        offsetB: [0, 1.25, 1.75],
        arenaOrbitDeg: 142,
        clashType: 'projectileClash',
        clashAtNorm: 0.5,
        speedMult: 1.34,
        flashStepEntry: true,
        firesProjectileA: true,
        firesProjectileB: true,
        deflectsProjectile: 'both',
      },
      {
        label: 'Point-Blank Twin Spirit-Cero Deadlock',
        clipAId: 'gun_04',
        clipBId: 'gun_v04',
        stanceA: 'gunKataWeave',
        stanceB: 'gunKataWeave',
        offsetA: [0, 0, -1.65],
        offsetB: [0, 0, 1.65],
        arenaOrbitDeg: 224,
        clashType: 'projectileClash',
        clashAtNorm: 0.46,
        speedMult: 1.42,
        flashStepEntry: true,
        firesProjectileA: true,
        firesProjectileB: true,
        deflectsProjectile: 'both',
      },
    ],
    finisherA: {
      clipId: 'gun_05',
      title: 'Coyote Fang Final Execution',
      tagline: 'Weaves through the crossfire deadlock & blows cold smoke over shoulder',
      loserReaction: 'knockbackSpin',
      winnerStrikeDistM: 2.8,
    },
    finisherB: {
      clipId: 'gun_a04',
      title: 'Zero-G Phantom Desperado',
      tagline: 'Flips clean over the shockwave into a devastating twin-cero drop',
      loserReaction: 'skyLaunchDrop',
      winnerStrikeDistM: 2.8,
    },
  },
];

/**
 * Returns a fully choreographed BurstZoneMatchupSpec for ANY ordered (weaponA, weaponB) pair
 * out of all 16 possible class combinations — automatically inverting A/B roles & offsets
 * when the reverse order is chosen so Hero vs Rival always plays the authentic asymmetric duel!
 */
export function getBurstZoneMatchup(
  weaponA: RandomizerWeaponClass,
  weaponB: RandomizerWeaponClass,
): BurstZoneMatchupSpec {
  const direct = CANONICAL_BURST_MATCHUPS.find(
    (m) => m.weaponA === weaponA && m.weaponB === weaponB,
  );
  if (direct) return direct;

  const reversed = CANONICAL_BURST_MATCHUPS.find(
    (m) => m.weaponA === weaponB && m.weaponB === weaponA,
  );
  if (!reversed) return CANONICAL_BURST_MATCHUPS[0];

  // Mirror A <-> B roles cleanly so Hero plays weaponA & Rival plays weaponB!
  return {
    ...reversed,
    id: `${weaponA}_vs_${weaponB}`,
    weaponA,
    weaponB,
    colorAHex: reversed.colorBHex,
    colorBHex: reversed.colorAHex,
    introClipIds: [reversed.introClipIds[1], reversed.introClipIds[0]],
    introStanceA: reversed.introStanceB,
    introStanceB: reversed.introStanceA,
    rounds: reversed.rounds.map((r) => ({
      ...r,
      clipAId: r.clipBId,
      clipBId: r.clipAId,
      stanceA: r.stanceB,
      stanceB: r.stanceA,
      offsetA: [-r.offsetB[0], r.offsetB[1], -r.offsetB[2]],
      offsetB: [-r.offsetA[0], r.offsetA[1], -r.offsetA[2]],
      firesProjectileA: r.firesProjectileB,
      firesProjectileB: r.firesProjectileA,
      deflectsProjectile:
        r.deflectsProjectile === 'A'
          ? 'B'
          : r.deflectsProjectile === 'B'
            ? 'A'
            : r.deflectsProjectile,
    })),
    finisherA: reversed.finisherB,
    finisherB: reversed.finisherA,
  };
}
