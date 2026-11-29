import {
  CombatClipSpec,
  CombatSolvedTrack,
  CombatStageChoreography,
  ComboContinuityMode,
} from './combatRigSpec';

export const STUDIO_DUMMY_POS: [number, number, number] = [0, 0, 1.18];
export const DUMMY_BASE_TORSO_Y = 1.18;
export const AIRBORNE_THRESHOLD_M = 0.42;
export const DEFAULT_LAUNCH_HEIGHT_M = 2.35;

export type OpponentAirPhase = 'grounded' | 'rising' | 'hover' | 'spiking' | 'falling';

export interface OpponentFrameSample {
  /** Frame index within the track (0..effectiveTotalFrames) */
  frame: number;
  /** Opponent world-space root elevation above dojo floor (meters) */
  airY: number;
  /** Opponent vertical velocity (m/s) */
  airVelY: number;
  /** World-space torso target center [x, y, z] */
  targetWorld: [number, number, number];
  /** Current airborne physics state */
  phase: OpponentAirPhase;
  /** True whenever opponent is meaningfully airborne (> AIRBORNE_THRESHOLD_M) */
  isAirborne: boolean;
  /** Cumulative consecutive aerial juggles since takeoff */
  juggleCount: number;
  /** Optional ground shockwave trigger on this frame ('launch' | 'slam') */
  groundShockwave?: 'launch' | 'slam';
}

export interface AdaptiveTrackPlan {
  trackIndex: number;
  clipId: string;
  /** Effective stage choreography (authored, or adaptively augmented for mid-air melee flash-steps / air juggles) */
  effectiveChoreography?: CombatStageChoreography;
  /** True when a grounded melee clip was dynamically adapted with a mid-air Shunpo flash-step */
  isAdaptiveAirMelee: boolean;
  /** True when a ranged clip (bow or dual pistols) is tracking an airborne opponent */
  isAdaptiveRangedAirTrack: boolean;
  /** Which side of the airborne opponent the melee attacker flash-stepped to */
  flashStepSide?: 'front' | 'behind';
  /** Opponent elevation entering this track */
  entryAirY: number;
  /** Opponent elevation leaving this track (at cancel for non-last tracks, totalFrames for last) */
  exitAirY: number;
  /** Deterministic per-frame opponent trajectory samples (length = effectiveTotalFrames + 1) */
  opponentFrames: OpponentFrameSample[];
}

export interface ComboContinuityPlan {
  mode: ComboContinuityMode;
  tracks: AdaptiveTrackPlan[];
  hasAdaptiveOverrides: boolean;
  maxOpponentAirY: number;
}

export function isRangedCombatClip(clip: CombatClipSpec): boolean {
  return (
    clip.weaponMode === 'reishiBow' ||
    clip.weaponMode === 'dualPistols' ||
    clip.category === 'quincy' ||
    clip.category === 'gunslinger'
  );
}

export function isMeleeCombatClip(clip: CombatClipSpec): boolean {
  return !isRangedCombatClip(clip);
}

export function clipStartsInSky(clip: CombatClipSpec): boolean {
  return (clip.stageChoreography?.fighterPos?.[1] ?? 0) > 0.5;
}

export function clipLaunchesOpponent(clip: CombatClipSpec): boolean {
  if (clip.stageChoreography?.dummyActions?.some((a) => a.action === 'launchSky')) return true;
  return clip.unityRole === 'launcher';
}

export function clipSpikesOpponentDown(clip: CombatClipSpec): boolean {
  return Boolean(clip.stageChoreography?.dummyActions?.some((a) => a.action === 'spikeDown'));
}

export function clipIsHeavyDownwardOrFinisher(clip: CombatClipSpec): boolean {
  return (
    clip.unityRole === 'finisher' ||
    clip.unityRole === 'airSmash' ||
    clipSpikesOpponentDown(clip) ||
    clip.id === 'quincy_05' ||
    clip.id === 'quincy_v05' ||
    clip.id === 'gun_05' ||
    clip.id === 'gun_v05'
  );
}

/**
 * Shared choreography stage transform evaluator used identically by 3D preview,
 * combo randomizer, and Unity export sidecars.
 */
export function evaluateStageTransformAtFrame(
  choreo: CombatStageChoreography | undefined,
  clampedF: number,
): { pos: [number, number, number]; yawDeg: number } {
  let pos: [number, number, number] = choreo?.fighterPos
    ? [choreo.fighterPos[0], choreo.fighterPos[1], choreo.fighterPos[2]]
    : [0, 0, 0];
  let yawDeg = choreo?.fighterYawDeg ?? 0;

  if (choreo?.teleportAtFrame !== undefined && choreo.teleportToPos) {
    const dashLen = choreo.dashFrames ?? 0;
    if (dashLen > 0) {
      const u = Math.max(0, Math.min(1, (clampedF - choreo.teleportAtFrame) / dashLen));
      const ease = u * u * (3 - 2 * u);
      pos = [
        pos[0] + (choreo.teleportToPos[0] - pos[0]) * ease,
        pos[1] + (choreo.teleportToPos[1] - pos[1]) * ease,
        pos[2] + (choreo.teleportToPos[2] - pos[2]) * ease,
      ];
      if (choreo.teleportToYawDeg !== undefined) {
        yawDeg = yawDeg + (choreo.teleportToYawDeg - yawDeg) * ease;
      }
    } else if (clampedF >= choreo.teleportAtFrame) {
      pos = [choreo.teleportToPos[0], choreo.teleportToPos[1], choreo.teleportToPos[2]];
      if (choreo.teleportToYawDeg !== undefined) {
        yawDeg = choreo.teleportToYawDeg;
      }
    }
  }

  if (
    choreo?.secondTeleportAtFrame !== undefined &&
    choreo.secondTeleportToPos &&
    clampedF >= choreo.secondTeleportAtFrame
  ) {
    pos = [
      choreo.secondTeleportToPos[0],
      choreo.secondTeleportToPos[1],
      choreo.secondTeleportToPos[2],
    ];
    if (choreo.secondTeleportToYawDeg !== undefined) {
      yawDeg = choreo.secondTeleportToYawDeg;
    }
  }

  return { pos, yawDeg };
}

interface SimOpponentState {
  airY: number;
  airVelY: number;
  airTargetY: number;
  phase: OpponentAirPhase;
  hoverTimerSec: number;
  juggleCount: number;
}

function applyOpponentAirAction(
  st: SimOpponentState,
  action: 'launchSky' | 'airJuggle' | 'spikeDown',
  targetY = DEFAULT_LAUNCH_HEIGHT_M,
): 'launch' | 'slam' | undefined {
  if (action === 'launchSky') {
    st.airTargetY = Math.max(1.85, targetY);
    st.phase = 'rising';
    st.airVelY = 14.5;
    st.hoverTimerSec = 2.4;
    st.juggleCount = 0;
    return 'launch';
  }
  if (action === 'airJuggle') {
    // Keep opponent cleanly suspended around current elevation (or lift slightly if drifting down)
    const desiredY = Math.max(1.75, Math.min(2.65, Math.max(st.airY + 0.12, targetY)));
    st.airTargetY = desiredY;
    st.phase = 'hover';
    st.airVelY = 2.4;
    st.hoverTimerSec = 2.15;
    st.juggleCount += 1;
    return undefined;
  }
  // spikeDown
  st.phase = 'spiking';
  st.airVelY = -21.0;
  st.hoverTimerSec = 0;
  return undefined;
}

function stepOpponentSimOneFrame(st: SimOpponentState, dt = 1 / 60): 'slam' | undefined {
  let shockwave: 'slam' | undefined;
  if (st.phase === 'rising') {
    st.airY += st.airVelY * dt;
    const distLeft = st.airTargetY - st.airY;
    if (distLeft <= 0.08 || st.airVelY <= 0.4) {
      st.airY = st.airTargetY;
      st.airVelY = 0;
      st.phase = 'hover';
    } else {
      st.airVelY = Math.max(1.8, distLeft * 11.5);
    }
  } else if (st.phase === 'hover') {
    st.hoverTimerSec -= dt;
    const springAcc = (st.airTargetY - st.airY) * 26 - st.airVelY * 6.5;
    st.airVelY += springAcc * dt;
    st.airY = Math.max(0.2, st.airY + st.airVelY * dt);
    if (st.hoverTimerSec <= 0) {
      st.phase = 'falling';
      st.airVelY = -2.8;
    }
  } else if (st.phase === 'falling') {
    // Natural gravity landing when unhit
    st.airVelY -= 14.5 * dt;
    st.airY += st.airVelY * dt;
    if (st.airY <= 0) {
      st.airY = 0;
      st.airVelY = 0;
      st.phase = 'grounded';
      st.juggleCount = 0;
      shockwave = 'slam';
    }
  } else if (st.phase === 'spiking') {
    // High-speed anime meteor smash slam
    st.airVelY -= 38.0 * dt;
    st.airY += st.airVelY * dt;
    if (st.airY <= 0) {
      st.airY = 0;
      st.airVelY = 0;
      st.phase = 'grounded';
      st.juggleCount = 0;
      shockwave = 'slam';
    }
  }
  return shockwave;
}

function cloneChoreography(c?: CombatStageChoreography): CombatStageChoreography {
  if (!c) return {};
  return {
    ...(c.fighterPos ? { fighterPos: [c.fighterPos[0], c.fighterPos[1], c.fighterPos[2]] } : {}),
    ...(c.fighterYawDeg !== undefined ? { fighterYawDeg: c.fighterYawDeg } : {}),
    ...(c.teleportAtFrame !== undefined ? { teleportAtFrame: c.teleportAtFrame } : {}),
    ...(c.teleportToPos
      ? { teleportToPos: [c.teleportToPos[0], c.teleportToPos[1], c.teleportToPos[2]] }
      : {}),
    ...(c.teleportToYawDeg !== undefined ? { teleportToYawDeg: c.teleportToYawDeg } : {}),
    ...(c.dashFrames !== undefined ? { dashFrames: c.dashFrames } : {}),
    ...(c.secondTeleportAtFrame !== undefined
      ? { secondTeleportAtFrame: c.secondTeleportAtFrame }
      : {}),
    ...(c.secondTeleportToPos
      ? {
          secondTeleportToPos: [
            c.secondTeleportToPos[0],
            c.secondTeleportToPos[1],
            c.secondTeleportToPos[2],
          ],
        }
      : {}),
    ...(c.secondTeleportToYawDeg !== undefined
      ? { secondTeleportToYawDeg: c.secondTeleportToYawDeg }
      : {}),
    ...(c.dummyActions
      ? { dummyActions: c.dummyActions.map((a) => ({ ...a })) }
      : {}),
  };
}

/**
 * Computes the complete deterministic opponent physics trajectory & adaptive choreography plan
 * for an entire combo sequence.
 *
 * - `adaptive` (default):
 *   - Melee grounded attacks following a launch automatically flash-step the ATTACKER
 *     (never the opponent!) to striking range & matching elevation in front of or behind the
 *     airborne opponent, rotating to face them and juggling them until a finisher/smash/landing.
 *   - Ranged grounded attacks (Bow / Dual Pistols) following a launch preserve the attacker's
 *     original animation & acrobatics while enabling procedural upper-body aiming + travel-time-led
 *     projectile targeting and keeping the opponent airborne.
 * - `strictAerial`:
 *   - Maintains continuous deterministic airborne opponent physics without teleporting grounded
 *     melee moves into the sky (paired with strict aerial randomizer filtering).
 * - `legacy`:
 *   - Preserves original authored choreography with zero adaptive overrides for comparison/rollback.
 */
export function computeComboContinuityPlan(
  tracks: CombatSolvedTrack[],
  mode: ComboContinuityMode,
): ComboContinuityPlan {
  const sim: SimOpponentState = {
    airY: 0,
    airVelY: 0,
    airTargetY: DEFAULT_LAUNCH_HEIGHT_M,
    phase: 'grounded',
    hoverTimerSec: 0,
    juggleCount: 0,
  };

  const trackPlans: AdaptiveTrackPlan[] = [];
  let hasAdaptiveOverrides = false;
  let maxOpponentAirY = 0;
  let lastFighterPos: [number, number, number] = [0, 0, 0];
  let adaptiveAirChaseCount = 0;

  for (let ti = 0; ti < tracks.length; ti++) {
    const track = tracks[ti];
    const clip = track.clip;
    const isLastTrack = ti === tracks.length - 1;
    const totalFrames = track.effectiveTotalFrames;
    const entryAirY = sim.airY;
    const entryIsAirborne =
      sim.airY > AIRBORNE_THRESHOLD_M || sim.phase === 'rising' || sim.phase === 'hover';

    const baseChoreo = clip.stageChoreography;
    let effectiveChoreo: CombatStageChoreography | undefined = baseChoreo
      ? cloneChoreography(baseChoreo)
      : undefined;

    let isAdaptiveAirMelee = false;
    let isAdaptiveRangedAirTrack = false;
    let flashStepSide: 'front' | 'behind' | undefined;

    const authoredActions = new Map<
      number,
      { contactIndex: number; action: 'launchSky' | 'airJuggle' | 'spikeDown'; targetY?: number }
    >();
    if (effectiveChoreo?.dummyActions) {
      for (const act of effectiveChoreo.dummyActions) {
        authoredActions.set(act.contactIndex, act);
      }
    }

    // Ensure launcher clips without explicit dummyActions actually launch the opponent in Adaptive & Strict Aerial modes!
    if (
      mode !== 'legacy' &&
      !clip.isLoop &&
      clip.unityRole === 'launcher' &&
      !Array.from(authoredActions.values()).some((a) => a.action === 'launchSky') &&
      track.effectiveContacts.length > 0
    ) {
      const launchIdx = track.effectiveContacts.length - 1;
      authoredActions.set(launchIdx, {
        contactIndex: launchIdx,
        action: 'launchSky',
        targetY: DEFAULT_LAUNCH_HEIGHT_M,
      });
      if (!effectiveChoreo) effectiveChoreo = {};
      effectiveChoreo.dummyActions = Array.from(authoredActions.values());
    }

    if (mode === 'adaptive' && !clip.isLoop && entryIsAirborne) {
      const isRanged = isRangedCombatClip(clip);
      const alreadyInSky = clipStartsInSky(clip);

      if (isRanged) {
        // RANGED ADAPTATION: Keep attacker's animation & acrobatics intact; enable upward aiming & air juggling!
        isAdaptiveRangedAirTrack = true;
        hasAdaptiveOverrides = true;

        const contactsCount = track.effectiveContacts.length;
        const shouldFinishDown =
          isLastTrack && (clipIsHeavyDownwardOrFinisher(clip) || clipSpikesOpponentDown(clip));

        if (contactsCount > 0) {
          for (let ci = 0; ci < contactsCount; ci++) {
            if (authoredActions.has(ci)) continue;
            const isFinalContact = ci === contactsCount - 1;
            if (shouldFinishDown && isFinalContact) {
              authoredActions.set(ci, { contactIndex: ci, action: 'spikeDown', targetY: 0 });
            } else {
              authoredActions.set(ci, {
                contactIndex: ci,
                action: 'airJuggle',
                targetY: Math.max(1.95, Math.min(2.55, entryAirY > 0.5 ? entryAirY : DEFAULT_LAUNCH_HEIGHT_M)),
              });
            }
          }
          if (!effectiveChoreo) effectiveChoreo = {};
          effectiveChoreo.dummyActions = Array.from(authoredActions.values());
        }
      } else if (!alreadyInSky) {
        // MELEE ADAPTATION: Automatically flash-step the ATTACKER (never the opponent!) to the opponent's elevation!
        isAdaptiveAirMelee = true;
        hasAdaptiveOverrides = true;
        adaptiveAirChaseCount += 1;

        // Alternate sides (behind -> front -> behind) relative to previous attacker position for dynamic Shonen chases!
        const prevBehind = lastFighterPos[2] > STUDIO_DUMMY_POS[2];
        const goBehind = adaptiveAirChaseCount === 1 ? !prevBehind : !prevBehind;
        flashStepSide = goBehind ? 'behind' : 'front';

        const airElevation = Math.max(1.55, Math.min(2.45, Math.max(entryAirY, sim.airTargetY) - 0.08));
        // Preserve canonical 1.18m striking distance from dummy (z = 0 in front, z = 2.36 behind) so clip reach lands cleanly!
        const targetFighterPos: [number, number, number] = goBehind
          ? [0, airElevation, STUDIO_DUMMY_POS[2] * 2]
          : [0, airElevation, 0];
        const targetFighterYawDeg = goBehind ? 180 : 0;

        effectiveChoreo = effectiveChoreo ?? {};
        // Shift any authored mid-clip teleports up to the airborne elevation if present, or anchor cleanly in air
        const origStartY = effectiveChoreo.fighterPos?.[1] ?? 0;
        const deltaY = airElevation - origStartY;
        effectiveChoreo.fighterPos = targetFighterPos;
        effectiveChoreo.fighterYawDeg = targetFighterYawDeg;

        if (effectiveChoreo.teleportToPos) {
          effectiveChoreo.teleportToPos = [
            effectiveChoreo.teleportToPos[0],
            Math.max(0.8, effectiveChoreo.teleportToPos[1] + deltaY),
            effectiveChoreo.teleportToPos[2],
          ];
        }

        // Assign aerial juggle on hits, and meteor spikeDown + ground landing on finisher / last move!
        const contactsCount = track.effectiveContacts.length;
        const shouldSpikeFinisher =
          clipIsHeavyDownwardOrFinisher(clip) || (isLastTrack && contactsCount > 0);

        if (contactsCount > 0) {
          for (let ci = 0; ci < contactsCount; ci++) {
            const isFinalContact = ci === contactsCount - 1;
            const existing = authoredActions.get(ci);
            if (existing?.action === 'spikeDown') continue;
            if (shouldSpikeFinisher && isFinalContact) {
              authoredActions.set(ci, { contactIndex: ci, action: 'spikeDown', targetY: 0 });
            } else {
              authoredActions.set(ci, {
                contactIndex: ci,
                action: 'airJuggle',
                targetY: Math.max(1.9, Math.min(2.55, airElevation + 0.12)),
              });
            }
          }
          effectiveChoreo.dummyActions = Array.from(authoredActions.values());
        }

        // If this is the final move and spikes the opponent down, land the attacker smoothly back on the dojo mat on recovery!
        if (isLastTrack && shouldSpikeFinisher && !effectiveChoreo.secondTeleportAtFrame) {
          const lastContactF = track.effectiveContacts[contactsCount - 1] ?? Math.floor(totalFrames * 0.55);
          const returnFrame = Math.min(
            totalFrames - 3,
            Math.max(lastContactF + 8, track.effectiveRecover - 2),
          );
          if (returnFrame > lastContactF + 3 && returnFrame < totalFrames) {
            effectiveChoreo.secondTeleportAtFrame = returnFrame;
            effectiveChoreo.secondTeleportToPos = [0, 0, goBehind ? 2.36 : 0];
            effectiveChoreo.secondTeleportToYawDeg = targetFighterYawDeg;
          }
        }
      }
    }

    // Build deterministic contact frame -> action lookup for simulation
    const contactActionAtFrame = new Map<
      number,
      { action: 'launchSky' | 'airJuggle' | 'spikeDown'; targetY?: number }
    >();
    if (!clip.isLoop) {
      for (const [ci, act] of authoredActions.entries()) {
        const cf = track.effectiveContacts[ci];
        if (cf !== undefined) {
          contactActionAtFrame.set(Math.round(cf), { action: act.action, targetY: act.targetY });
        }
      }
    }

    // In Legacy mode, match original behavior: if a track has no airborne continuity and starts grounded after a non-sky clip,
    // opponent still follows authored physics cleanly; we never fabricate extra actions in legacy mode.
    const opponentFrames: OpponentFrameSample[] = [];
    const simAtCancel = { captured: false, state: { ...sim } };
    const cancelFrameInt = Math.min(totalFrames, Math.max(0, Math.round(track.effectiveCancel)));

    for (let f = 0; f <= totalFrames; f++) {
      let shockwave: 'launch' | 'slam' | undefined;

      if (f > 0) {
        const stepWave = stepOpponentSimOneFrame(sim, 1 / 60);
        if (stepWave) shockwave = stepWave;
      }

      const act = contactActionAtFrame.get(f);
      if (act) {
        const actWave = applyOpponentAirAction(sim, act.action, act.targetY);
        if (actWave) shockwave = actWave;
      }

      if (sim.airY > maxOpponentAirY) maxOpponentAirY = sim.airY;

      opponentFrames.push({
        frame: f,
        airY: sim.airY,
        airVelY: sim.airVelY,
        targetWorld: [STUDIO_DUMMY_POS[0], DUMMY_BASE_TORSO_Y + sim.airY, STUDIO_DUMMY_POS[2]],
        phase: sim.phase,
        isAirborne: sim.airY > AIRBORNE_THRESHOLD_M || sim.phase === 'rising' || sim.phase === 'hover',
        juggleCount: sim.juggleCount,
        ...(shockwave ? { groundShockwave: shockwave } : {}),
      });

      // Capture exact physics state at effectiveCancel for seamless transition into next track!
      if (!isLastTrack && f === cancelFrameInt) {
        simAtCancel.captured = true;
        simAtCancel.state = { ...sim };
      }
    }

    // Advance handoff state to next track from effectiveCancel (exact Budokai chain handoff frame!)
    if (!isLastTrack && simAtCancel.captured) {
      sim.airY = simAtCancel.state.airY;
      sim.airVelY = simAtCancel.state.airVelY;
      sim.airTargetY = simAtCancel.state.airTargetY;
      sim.phase = simAtCancel.state.phase;
      sim.hoverTimerSec = simAtCancel.state.hoverTimerSec;
      sim.juggleCount = simAtCancel.state.juggleCount;
    }

    const exitEvalF = isLastTrack ? totalFrames : cancelFrameInt;
    const exitTransform = evaluateStageTransformAtFrame(effectiveChoreo, exitEvalF);
    lastFighterPos = exitTransform.pos;

    trackPlans.push({
      trackIndex: ti,
      clipId: clip.id,
      effectiveChoreography: effectiveChoreo,
      isAdaptiveAirMelee,
      isAdaptiveRangedAirTrack,
      flashStepSide,
      entryAirY,
      exitAirY: sim.airY,
      opponentFrames,
    });
  }

  return {
    mode,
    tracks: trackPlans,
    hasAdaptiveOverrides,
    maxOpponentAirY,
  };
}

/**
 * Deterministically samples the opponent's exact airborne position, elevation, velocity,
 * and state at any (trackIndex, floatFrame). Produces identical results across all playback
 * speeds, pauses, timeline scrubbing, and frame stepping!
 */
export function sampleOpponentStateAt(
  plan: ComboContinuityPlan,
  trackIndex: number,
  floatFrame: number,
): OpponentFrameSample {
  const tp = plan.tracks[Math.max(0, Math.min(plan.tracks.length - 1, trackIndex))];
  if (!tp || tp.opponentFrames.length === 0) {
    return {
      frame: 0,
      airY: 0,
      airVelY: 0,
      targetWorld: [STUDIO_DUMMY_POS[0], DUMMY_BASE_TORSO_Y, STUDIO_DUMMY_POS[2]],
      phase: 'grounded',
      isAirborne: false,
      juggleCount: 0,
    };
  }
  const maxIdx = tp.opponentFrames.length - 1;
  const clamped = Math.max(0, Math.min(maxIdx, floatFrame));
  const i0 = Math.floor(clamped);
  const i1 = Math.min(maxIdx, i0 + 1);
  const alpha = clamped - i0;
  const a = tp.opponentFrames[i0];
  const b = tp.opponentFrames[i1];
  const airY = a.airY + (b.airY - a.airY) * alpha;
  const airVelY = a.airVelY + (b.airVelY - a.airVelY) * alpha;
  return {
    frame: Math.round(clamped),
    airY,
    airVelY,
    targetWorld: [STUDIO_DUMMY_POS[0], DUMMY_BASE_TORSO_Y + airY, STUDIO_DUMMY_POS[2]],
    phase: alpha < 0.5 ? a.phase : b.phase,
    isAirborne: airY > AIRBORNE_THRESHOLD_M || a.phase === 'rising' || a.phase === 'hover',
    juggleCount: alpha < 0.5 ? a.juggleCount : b.juggleCount,
    groundShockwave: a.groundShockwave ?? (alpha > 0.5 ? b.groundShockwave : undefined),
  };
}

/**
 * Computes a travel-time-led intercept point for arrows & bullets aimed at a moving airborne opponent.
 * Accounts for projectile flight time and opponent vertical velocity (clamped cleanly so targets stay believable).
 */
export function predictProjectileIntercept(
  originWorld: [number, number, number],
  dummyTargetWorld: [number, number, number],
  dummyAirVelY: number,
  projectileSpeedMps: number,
): [number, number, number] {
  const dist = Math.hypot(
    dummyTargetWorld[0] - originWorld[0],
    dummyTargetWorld[1] - originWorld[1],
    dummyTargetWorld[2] - originWorld[2],
  );
  const flightSec = Math.min(0.22, dist / Math.max(8, projectileSpeedMps));
  // Subtle gravity-aware vertical lead clamped within +-0.55m of current torso center
  const leadDy = Math.max(-0.55, Math.min(0.55, dummyAirVelY * flightSec * 0.72));
  const predictedY = Math.max(0.55, dummyTargetWorld[1] + leadDy);
  return [dummyTargetWorld[0], predictedY, dummyTargetWorld[2]];
}
