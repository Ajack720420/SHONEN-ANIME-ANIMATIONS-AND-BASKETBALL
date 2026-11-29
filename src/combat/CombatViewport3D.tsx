import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  CombatCameraPresetId,
  CombatRangedVolleyStyle,
  CombatSolvedFrame,
  CombatSolvedTrack,
  CombatViewportOptions,
  ComboContinuityMode,
  LimbCode,
} from './combatRigSpec';
import {
  alignSolvedFrameHemisphere,
  blendSolvedCombatFrames,
  mirrorLimbCode,
  sampleSolvedCombatFrame,
} from './combatSolver';
import {
  computeComboContinuityPlan,
  evaluateStageTransformAtFrame,
  predictProjectileIntercept,
  sampleOpponentStateAt,
} from './adaptiveContinuity';
import { buildShonenDojo, DojoBuildResult } from './dojoBuilder';
import { buildShonenFighterRig, FighterRigInstance } from './fighterRig';
import { combatAudioEngine, CombatSfxConfig } from './combatAudioEngine';

export interface CombatLiveTelemetry {
  activeTrackIndex: number;
  clipName: string;
  currentFrame: number;
  totalFrames: number;
  strikingLimb: LimbCode;
  forwardReachM: number;
  limbVelocityMps: number;
  phaseLabel: 'ANTICIPATION' | 'STRIKE' | 'CONTACT' | 'CANCEL WINDOW' | 'RECOVERY' | 'LOOP';
  isContact: boolean;
}

interface CombatViewport3DProps {
  /** Tracks to play: length 1 for single-clip mode, length > 1 for continuous Chain Combo mode */
  tracks: CombatSolvedTrack[];
  /** Current active track index (controlled when scrubbed or stepped) */
  activeTrackIndex: number;
  /** Current frame within the active track */
  currentFrame: number;
  isPlaying: boolean;
  playbackSpeed: number;
  mirror: boolean;
  cameraPreset: CombatCameraPresetId;
  cameraResetNonce: number;
  viewportOptions: CombatViewportOptions;
  sfxConfig: CombatSfxConfig;
  continuityMode?: ComboContinuityMode;
  onFrameAdvance: (trackIndex: number, frame: number, telemetry: CombatLiveTelemetry) => void;
  onImpactHit?: (info: { isHeavy: boolean; isKatana: boolean; isFinisher: boolean }) => void;
}

const CAMERA_PRESETS: Record<
  CombatCameraPresetId,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  // Pulled back wide & aimed at y=0.56 so fighter (Z=0) + moved dummy (Z=1.18m) + reach rings sit cleanly ABOVE the bottom studio dock!
  broadcast: { pos: [4.65, 2.38, 4.35], target: [0.0, 0.56, 0.54] },
  side: { pos: [5.45, 1.58, 0.62], target: [0.0, 0.58, 0.56] },
  overShoulder: { pos: [-2.70, 2.25, -3.70], target: [0.0, 0.64, 0.70] },
  front: { pos: [0.40, 1.95, 5.75], target: [0.0, 0.58, 0.45] },
  topReach: { pos: [0.0, 6.50, 1.05], target: [0.0, 0.05, 0.55] },
};

function computePhaseLabel(
  track: CombatSolvedTrack,
  frameInt: number,
): { label: CombatLiveTelemetry['phaseLabel']; isContact: boolean } {
  if (track.clip.isLoop) return { label: 'LOOP', isContact: false };
  const contacts = track.effectiveContacts;
  const isContact = contacts.some((c) => Math.abs(frameInt - c) <= 1);
  if (isContact) return { label: 'CONTACT', isContact: true };
  const firstContact = contacts[0] ?? 10;
  if (frameInt < Math.max(2, Math.floor(firstContact * 0.65))) {
    return { label: 'ANTICIPATION', isContact: false };
  }
  if (frameInt < firstContact) {
    return { label: 'STRIKE', isContact: false };
  }
  if (frameInt <= track.effectiveCancel + 2) {
    return { label: 'CANCEL WINDOW', isContact: false };
  }
  return { label: 'RECOVERY', isContact: false };
}

function getActiveLimbAtFrame(
  track: CombatSolvedTrack,
  frameInt: number,
  mirror: boolean,
): LimbCode {
  const contacts = track.effectiveContacts;
  const limbs = track.clip.limbs;
  if (limbs.length === 0) return mirrorLimbCode('RH', mirror);
  if (limbs.length === 1 || contacts.length <= 1) {
    return mirrorLimbCode(limbs[0], mirror);
  }
  // Pick the limb whose contact frame is nearest (or upcoming)
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < contacts.length; i++) {
    const d = Math.abs(frameInt - contacts[i]);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = Math.min(i, limbs.length - 1);
    }
  }
  return mirrorLimbCode(limbs[bestIdx], mirror);
}

export const CombatViewport3D: React.FC<CombatViewport3DProps> = ({
  tracks,
  activeTrackIndex,
  currentFrame,
  isPlaying,
  playbackSpeed,
  mirror,
  cameraPreset,
  cameraResetNonce,
  viewportOptions,
  sfxConfig,
  continuityMode = 'adaptive',
  onFrameAdvance,
  onImpactHit,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const continuityPlan = useMemo(
    () => computeComboContinuityPlan(tracks, continuityMode),
    [tracks, continuityMode],
  );

  // Live mutable refs so the Three.js RAF loop stays rock-solid without recreating WebGL context
  const stateRef = useRef({
    tracks,
    continuityMode,
    continuityPlan,
    activeTrackIndex,
    floatFrame: currentFrame,
    isPlaying,
    playbackSpeed,
    mirror,
    viewportOptions,
    sfxConfig,
    onFrameAdvance,
    onImpactHit,
    lastHitKey: '',
    lastShockwaveKey: '',
    firedSfxKeys: new Set<string>(),
    hitstopRemainingSec: 0,
    shakeIntensity: 0,
    shakePhase: 0,
    lastEmitTime: 0,
  });

  stateRef.current.tracks = tracks;
  stateRef.current.continuityMode = continuityMode;
  stateRef.current.continuityPlan = continuityPlan;
  stateRef.current.isPlaying = isPlaying;
  stateRef.current.playbackSpeed = playbackSpeed;
  stateRef.current.mirror = mirror;
  stateRef.current.viewportOptions = viewportOptions;
  stateRef.current.sfxConfig = sfxConfig;
  stateRef.current.onFrameAdvance = onFrameAdvance;
  stateRef.current.onImpactHit = onImpactHit;

  // Sync external scrubs / track switches into live playback state
  const prevExternalRef = useRef({
    trackIdx: activeTrackIndex,
    frame: currentFrame,
    tracksRef: tracks,
  });

  if (
    prevExternalRef.current.tracksRef !== tracks ||
    prevExternalRef.current.trackIdx !== activeTrackIndex ||
    Math.abs(prevExternalRef.current.frame - currentFrame) > 0.75
  ) {
    stateRef.current.activeTrackIndex = Math.max(0, Math.min(tracks.length - 1, activeTrackIndex));
    stateRef.current.floatFrame = currentFrame;
    stateRef.current.lastHitKey = '';
    stateRef.current.firedSfxKeys.clear();
    prevExternalRef.current = {
      trackIdx: activeTrackIndex,
      frame: currentFrame,
      tracksRef: tracks,
    };
  }

  // Camera transition target ref
  const cameraGoalRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(...CAMERA_PRESETS.broadcast.pos),
    target: new THREE.Vector3(...CAMERA_PRESETS.broadcast.target),
  });

  useEffect(() => {
    const preset = CAMERA_PRESETS[cameraPreset] ?? CAMERA_PRESETS.broadcast;
    cameraGoalRef.current.pos.set(...preset.pos);
    cameraGoalRef.current.target.set(...preset.target);
    cameraGoalRef.current.active = true;
  }, [cameraPreset, cameraResetNonce]);

  const fighterRef = useRef<FighterRigInstance | null>(null);
  const dojoRef = useRef<DojoBuildResult | null>(null);

  // Update visual toggle props immediately when viewportOptions or mirror stance change
  useEffect(() => {
    if (fighterRef.current) {
      fighterRef.current.setBoneOverlayMode(viewportOptions.showBones, viewportOptions.xrayBones);
      fighterRef.current.setSwordMode(viewportOptions.showSword, mirror ? 'L' : 'R');
      fighterRef.current.setBowMode(viewportOptions.showBow, mirror ? 'R' : 'L');
      fighterRef.current.setPistolsMode(viewportOptions.showPistols);
      fighterRef.current.setSwordIKHandleVisible(
        viewportOptions.showSwordIKHandle || viewportOptions.showBones,
      );
      if (!viewportOptions.showTrail) fighterRef.current.resetTrail();
    }
    if (dojoRef.current) {
      dojoRef.current.dummyRig.root.visible = viewportOptions.showDummy;
      dojoRef.current.reachRingsGroup.visible = viewportOptions.showReachRings;
    }
  }, [viewportOptions, mirror]);

  // Sync SFX engine configuration
  useEffect(() => {
    combatAudioEngine.setConfig(sfxConfig);
  }, [sfxConfig]);

  // Reset trail, fighter root, and dummy when switching clip list
  useEffect(() => {
    fighterRef.current?.resetTrail();
    if (fighterRef.current) {
      fighterRef.current.root.position.set(0, 0, 0);
      fighterRef.current.root.rotation.set(0, 0, 0);
    }
    dojoRef.current?.dummyRig.reset();
  }, [tracks]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0c0d16);
    scene.fog = new THREE.FogExp2(0x0c0d16, 0.032);

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 240);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.08, 100);
    camera.position.set(...CAMERA_PRESETS.broadcast.pos);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // Detect software WebGL (SwiftShader / llvmpipe) to prevent main-thread starvation
    const gl = renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) : '';
    const isSoftwareGl = /SwiftShader|llvmpipe|Software/i.test(rendererStr);

    // Studio IBL reflections via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.55;

    // Warm World Tournament 3-point lighting
    const hemi = new THREE.HemisphereLight(0xffeed4, 0x1c2540, 0.72);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.25);
    keyLight.position.set(5.5, 8.5, 4.8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.camera.left = -4.5;
    keyLight.shadow.camera.right = 4.5;
    keyLight.shadow.camera.top = 4.5;
    keyLight.shadow.camera.bottom = -4.5;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x6ea8ff, 0.95);
    rimLight.position.set(-4.5, 4.2, -5.0);
    scene.add(rimLight);

    // Build Dojo & Shonen Fighter Rig
    const dojo = buildShonenDojo(renderer.capabilities.getMaxAnisotropy());
    scene.add(dojo.group);
    dojoRef.current = dojo;

    const fighter = buildShonenFighterRig();
    scene.add(fighter.root);
    fighterRef.current = fighter;

    // Shunpo / Instant Transmission 3D Vanish-Warp VFX pool (4 reusable bursts: energy pillar + double warp ring)
    const warpPool: Array<{
      group: THREE.Group;
      pillarMat: THREE.MeshBasicMaterial;
      ringMat: THREE.MeshBasicMaterial;
      pillar: THREE.Mesh;
      ring: THREE.Mesh;
      progress: number;
    }> = [];
    const warpPillarGeo = new THREE.CylinderGeometry(0.18, 0.34, 1.95, 16, 1, true);
    const warpRingGeo = new THREE.RingGeometry(0.18, 0.36, 28);
    warpRingGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      g.visible = false;
      const pMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const rMat = new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const pillar = new THREE.Mesh(warpPillarGeo, pMat);
      pillar.position.y = 0.96;
      const ring = new THREE.Mesh(warpRingGeo, rMat);
      ring.position.y = 0.85;
      g.add(pillar);
      g.add(ring);
      scene.add(g);
      warpPool.push({ group: g, pillarMat: pMat, ringMat: rMat, pillar, ring, progress: 1 });
    }
    let warpCursor = 0;
    const spawnWarpBurst = (pos: [number, number, number], isKatana: boolean) => {
      const slot = warpPool[warpCursor % warpPool.length];
      warpCursor++;
      slot.group.position.set(pos[0], pos[1], pos[2]);
      slot.group.visible = true;
      slot.progress = 0;
      slot.pillarMat.color.setHex(isKatana ? 0x38bdf8 : 0xfbbf24);
      slot.ringMat.color.setHex(isKatana ? 0xf43f5e : 0x38bdf8);
      slot.pillarMat.opacity = 0.88;
      slot.ringMat.opacity = 0.95;
      slot.pillar.scale.set(1.0, 1.0, 1.0);
      slot.ring.scale.setScalar(0.5);
    };

    // Quincy Reishi Spirit Arrow Projectile Pool (18 reusable glowing energy bolts for single, fan, barrage, Licht Regen & Heilig Cannon!)
    const arrowPool: Array<{
      group: THREE.Group;
      coreMat: THREE.MeshBasicMaterial;
      auraMat: THREE.MeshBasicMaterial;
      start: THREE.Vector3;
      end: THREE.Vector3;
      progress: number;
      delay: number;
      duration: number;
      active: boolean;
      impacted: boolean;
      burstColor: number;
      burstScale: number;
    }> = [];
    const arrowShaftGeo = new THREE.CylinderGeometry(0.011, 0.006, 1.15, 8);
    arrowShaftGeo.rotateX(Math.PI / 2);
    const arrowAuraGeo = new THREE.CylinderGeometry(0.028, 0.014, 1.38, 8);
    arrowAuraGeo.rotateX(Math.PI / 2);
    const arrowTipGeo = new THREE.ConeGeometry(0.044, 0.19, 4);
    arrowTipGeo.rotateX(Math.PI / 2);
    const arrowFletchGeo = new THREE.BoxGeometry(0.095, 0.005, 0.16);

    for (let i = 0; i < 18; i++) {
      const g = new THREE.Group();
      g.visible = false;
      const cMat = new THREE.MeshBasicMaterial({
        color: 0xe0f8ff,
        transparent: true,
        opacity: 0.98,
        depthWrite: false,
      });
      const aMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
      });
      const shaft = new THREE.Mesh(arrowShaftGeo, cMat);
      const aura = new THREE.Mesh(arrowAuraGeo, aMat);
      aura.position.z = -0.06;
      const tip = new THREE.Mesh(arrowTipGeo, cMat);
      tip.position.z = 0.62;
      const f1 = new THREE.Mesh(arrowFletchGeo, aMat);
      f1.position.z = -0.46;
      const f2 = new THREE.Mesh(arrowFletchGeo, aMat);
      f2.position.z = -0.46;
      f2.rotation.z = Math.PI / 2;
      g.add(shaft, aura, tip, f1, f2);
      scene.add(g);
      arrowPool.push({
        group: g,
        coreMat: cMat,
        auraMat: aMat,
        start: new THREE.Vector3(),
        end: new THREE.Vector3(),
        progress: 1,
        delay: 0,
        duration: 0.12,
        active: false,
        impacted: false,
        burstColor: 0x38bdf8,
        burstScale: 1,
      });
    }
    let arrowCursor = 0;

    // Quincy Reishi Cross Explosion Pool (4 reusable 4-point star + shockwave ring bursts on dummy impact)
    const quincyBurstPool: Array<{
      group: THREE.Group;
      starMat: THREE.MeshBasicMaterial;
      ringMat: THREE.MeshBasicMaterial;
      ring: THREE.Mesh;
      cross: THREE.Group;
      progress: number;
      baseScale: number;
    }> = [];
    const crossBarGeo = new THREE.BoxGeometry(0.75, 0.055, 0.055);
    const burstRingGeo = new THREE.RingGeometry(0.14, 0.34, 28);
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      g.visible = false;
      const sMat = new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const rMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const cross = new THREE.Group();
      const b1 = new THREE.Mesh(crossBarGeo, sMat);
      const b2 = new THREE.Mesh(crossBarGeo, sMat);
      b2.rotation.z = Math.PI / 2;
      const b3 = new THREE.Mesh(crossBarGeo, sMat);
      b3.rotation.y = Math.PI / 2;
      cross.add(b1, b2, b3);
      const ring = new THREE.Mesh(burstRingGeo, rMat);
      g.add(cross, ring);
      scene.add(g);
      quincyBurstPool.push({
        group: g,
        starMat: sMat,
        ringMat: rMat,
        ring,
        cross,
        progress: 1,
        baseScale: 1,
      });
    }
    let quincyBurstCursor = 0;

    const spawnQuincyImpactBurst = (pos: THREE.Vector3, colorHex: number, scale = 1.0) => {
      const slot = quincyBurstPool[quincyBurstCursor % quincyBurstPool.length];
      quincyBurstCursor++;
      slot.group.position.copy(pos);
      slot.group.visible = true;
      slot.progress = 0;
      slot.baseScale = scale;
      slot.starMat.color.setHex(0xe0f8ff);
      slot.ringMat.color.setHex(colorHex);
      slot.starMat.opacity = 0.96;
      slot.ringMat.opacity = 0.92;
      slot.cross.scale.setScalar(0.35 * scale);
      slot.ring.scale.setScalar(0.45 * scale);
    };

    const _vArrowDir = new THREE.Vector3();
    const _vArrowLook = new THREE.Vector3();
    const spawnReishiVolley = (
      origin: [number, number, number],
      dummyCenter: [number, number, number],
      style: CombatRangedVolleyStyle,
      arrowCountOverride?: number,
      colorHexStr?: string,
      dualOrigins?: { left: [number, number, number]; right: [number, number, number]; hand: 'L' | 'R' | 'both' },
    ) => {
      const parsedHex =
        colorHexStr && colorHexStr.startsWith('#')
          ? parseInt(colorHexStr.slice(1), 16)
          : null;
      const isPistolStyle =
        style === 'pistolShot' ||
        style === 'dualCrossShot' ||
        style === 'gunKataBarrage' ||
        style === 'twinCannon';
      const isViolet = style === 'heiligCannon';
      const auraHex =
        parsedHex !== null && !Number.isNaN(parsedHex)
          ? parsedHex
          : isPistolStyle
            ? style === 'twinCannon'
              ? 0xf43f5e
              : 0xf97316
            : isViolet
              ? 0xa855f7
              : style === 'lichtRegen'
                ? 0x60a5fa
                : 0x38bdf8;
      const count =
        arrowCountOverride ??
        (style === 'lichtRegen'
          ? 9
          : style === 'gunKataBarrage'
            ? 6
            : style === 'heiligCannon'
              ? 5
              : style === 'rapidStream'
                ? 4
                : style === 'tripleFan'
                  ? 3
                  : style === 'dualCrossShot' || style === 'twinCannon'
                    ? 2
                    : 1);

      for (let i = 0; i < count; i++) {
        const slot = arrowPool[arrowCursor % arrowPool.length];
        arrowCursor++;
        slot.active = true;
        slot.impacted = false;
        slot.progress = 0;
        slot.auraMat.color.setHex(auraHex);
        slot.coreMat.color.setHex(
          isPistolStyle ? 0xfff8dc : isViolet && i === 0 ? 0xf5d0fe : 0xe0f8ff,
        );
        slot.burstColor = auraHex;

        // Pick muzzle origin for Dual Pistols (alternates Left Silver Wolf & Right Ebony Fang on 'both'!)
        const shotOrigin: [number, number, number] = dualOrigins
          ? dualOrigins.hand === 'L'
            ? dualOrigins.left
            : dualOrigins.hand === 'R'
              ? dualOrigins.right
              : i % 2 === 0
                ? dualOrigins.right
                : dualOrigins.left
          : origin;

        if (isPistolStyle && dualOrigins && dualOrigins.hand === 'both') {
          // Silver Wolf (Left) fires electric cyan tracers; Ebony Fang (Right) fires molten gold/crimson tracers!
          const isLeftShot = i % 2 === 1;
          const handHex = style === 'twinCannon' ? (isLeftShot ? 0x38bdf8 : 0xf43f5e) : isLeftShot ? 0x38bdf8 : 0xf59e0b;
          slot.auraMat.color.setHex(handHex);
          slot.burstColor = handHex;
        }

        if (style === 'lichtRegen') {
          // Heavenly vertical/angled rain of glowing Reishi spears plunging from high sky onto dummy!
          const angle = (i / Math.max(1, count)) * Math.PI * 2;
          const spreadR = i === 0 ? 0.05 : 0.45 + (i % 3) * 0.28;
          slot.start.set(
            dummyCenter[0] + Math.cos(angle) * spreadR * 1.45,
            Math.max(4.8, dummyCenter[1] + 3.4) + (i % 3) * 0.45,
            dummyCenter[2] + Math.sin(angle) * spreadR * 1.45 - 0.55,
          );
          slot.end.set(
            dummyCenter[0] + Math.cos(angle) * 0.16,
            Math.max(0.25, dummyCenter[1] - 0.35 + (i % 2) * 0.25),
            dummyCenter[2] + Math.sin(angle) * 0.16,
          );
          slot.delay = i * 0.026;
          slot.duration = 0.14;
          slot.group.scale.set(1.15, 1.15, 1.45);
          slot.burstScale = i === 0 ? 1.85 : 0.95;
        } else if (style === 'twinCannon') {
          // Twin super-charged Shonen Spirit-Cero Cannon beams blasting simultaneously from BOTH pistols!
          const offsetX = i % 2 === 0 ? -0.09 : 0.09;
          slot.start.set(shotOrigin[0], shotOrigin[1], shotOrigin[2]);
          slot.end.set(dummyCenter[0] + offsetX, dummyCenter[1] + (i === 0 ? 0.04 : -0.04), dummyCenter[2]);
          slot.delay = i * 0.015;
          slot.duration = 0.12;
          slot.group.scale.set(1.95, 1.95, 2.25);
          slot.burstScale = 2.0;
        } else if (style === 'gunKataBarrage') {
          // Rapid-fire swirling Gun-Kata bullet storm alternating Left & Right pistols!
          const jitterX = ((i % 3) - 1) * 0.14;
          const jitterY = ((i % 2) - 0.5) * 0.22;
          slot.start.set(shotOrigin[0], shotOrigin[1], shotOrigin[2]);
          slot.end.set(dummyCenter[0] + jitterX, dummyCenter[1] + jitterY, dummyCenter[2]);
          slot.delay = i * 0.028;
          slot.duration = 0.075;
          slot.group.scale.set(0.68, 0.68, 1.18);
          slot.burstScale = 0.92;
        } else if (style === 'dualCrossShot') {
          // Synchronized twin cross-arm X-shot bullets from both muzzles!
          const spread = i % 2 === 0 ? -0.10 : 0.10;
          slot.start.set(shotOrigin[0], shotOrigin[1], shotOrigin[2]);
          slot.end.set(dummyCenter[0] + spread, dummyCenter[1] + (i % 2 === 0 ? 0.06 : -0.06), dummyCenter[2]);
          slot.delay = i * 0.016;
          slot.duration = 0.08;
          slot.group.scale.set(0.78, 0.78, 1.3);
          slot.burstScale = 1.15;
        } else if (style === 'pistolShot') {
          // Blazing single high-velocity Shonen hand-cannon tracer round!
          slot.start.set(shotOrigin[0], shotOrigin[1], shotOrigin[2]);
          slot.end.set(dummyCenter[0], dummyCenter[1], dummyCenter[2]);
          slot.delay = i * 0.03;
          slot.duration = 0.075;
          slot.group.scale.set(0.75, 0.75, 1.25);
          slot.burstScale = 1.05;
        } else if (style === 'heiligCannon') {
          // Giant central piercing spirit mega-lance + 4 surrounding vortex bolts!
          const isMain = i === 0;
          const a = ((i - 1) / Math.max(1, count - 1)) * Math.PI * 2;
          const r = isMain ? 0 : 0.28;
          slot.start.set(origin[0] + Math.cos(a) * r, origin[1] + Math.sin(a) * r, origin[2]);
          slot.end.set(
            dummyCenter[0] + Math.cos(a) * (isMain ? 0 : 0.12),
            dummyCenter[1] + Math.sin(a) * (isMain ? 0 : 0.12),
            dummyCenter[2],
          );
          slot.delay = isMain ? 0 : 0.02 * i;
          slot.duration = isMain ? 0.15 : 0.12;
          slot.group.scale.set(isMain ? 2.55 : 0.95, isMain ? 2.55 : 0.95, isMain ? 2.35 : 1.15);
          slot.burstScale = isMain ? 2.15 : 0.85;
        } else if (style === 'tripleFan') {
          const spread = (i - (count - 1) / 2) * 0.26;
          slot.start.set(origin[0], origin[1], origin[2]);
          slot.end.set(
            dummyCenter[0] + spread,
            dummyCenter[1] + (i === 1 ? 0.12 : -0.06),
            dummyCenter[2],
          );
          slot.delay = i * 0.015;
          slot.duration = 0.11;
          slot.group.scale.set(1.0, 1.0, 1.2);
          slot.burstScale = i === 1 ? 1.25 : 0.85;
        } else if (style === 'rapidStream') {
          slot.start.set(
            origin[0] + (i % 2 === 0 ? 0.05 : -0.05),
            origin[1] + (i - 1.5) * 0.04,
            origin[2],
          );
          slot.end.set(
            dummyCenter[0] + (i - 1.5) * 0.08,
            dummyCenter[1] + (i % 2 === 0 ? 0.10 : -0.08),
            dummyCenter[2],
          );
          slot.delay = i * 0.036;
          slot.duration = 0.10;
          slot.group.scale.set(0.95, 0.95, 1.18);
          slot.burstScale = 0.95;
        } else {
          slot.start.set(origin[0], origin[1], origin[2]);
          slot.end.set(dummyCenter[0], dummyCenter[1], dummyCenter[2]);
          slot.delay = 0;
          slot.duration = 0.105;
          slot.group.scale.set(1.15, 1.15, 1.35);
          slot.burstScale = 1.25;
        }
        slot.group.visible = slot.delay === 0;
        slot.group.position.copy(slot.start);
        slot.group.lookAt(slot.end);
      }
    };

    let prevStagePos: [number, number, number] = [0, 0, 0];
    let prevStageYaw = 0;
    let prevTrackId = '';
    let lastSolvedFrame: CombatSolvedFrame | null = null;
    let transitionFromFrame: CombatSolvedFrame | null = null;
    let transitionFromStagePos: [number, number, number] = [0, 0, 0];
    let transitionFromStageYaw = 0;
    let transitionDurationFrames = 0;
    let transitionBlendStage = false;
    let transitionTargetTrackId = '';
    let transitionTargetTrackIdx = -1;

    // Apply initial visibility options
    fighter.setBoneOverlayMode(
      stateRef.current.viewportOptions.showBones,
      stateRef.current.viewportOptions.xrayBones,
    );
    fighter.setSwordMode(
      stateRef.current.viewportOptions.showSword,
      stateRef.current.mirror ? 'L' : 'R',
    );
    fighter.setBowMode(
      stateRef.current.viewportOptions.showBow,
      stateRef.current.mirror ? 'R' : 'L',
    );
    fighter.setPistolsMode(stateRef.current.viewportOptions.showPistols);
    fighter.setSwordIKHandleVisible(
      stateRef.current.viewportOptions.showSwordIKHandle ||
        stateRef.current.viewportOptions.showBones,
    );
    dojo.dummyRig.root.visible = stateRef.current.viewportOptions.showDummy;
    dojo.reachRingsGroup.visible = stateRef.current.viewportOptions.showReachRings;

    // Smooth OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(...CAMERA_PRESETS.broadcast.target);
    controls.minDistance = 1.45;
    controls.maxDistance = 16.0;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.update();

    const cancelGoal = () => {
      cameraGoalRef.current.active = false;
    };
    controls.addEventListener('start', cancelGoal);

    // ResizeObserver
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 200);
      const h = Math.max(Math.floor(entry.contentRect.height), 200);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    let disposed = false;
    let rafId = 0;
    let lastTime = performance.now();
    const shakeOffset = new THREE.Vector3();

    const afterDraw = (fn: () => void) => {
      if (isSoftwareGl) {
        setTimeout(() => {
          if (!disposed) rafId = requestAnimationFrame(fn);
        }, 0);
      } else {
        rafId = requestAnimationFrame(fn);
      }
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.06);
      lastTime = now;

      const s = stateRef.current;
      const activeTracks = s.tracks;

      // Sync Turntable Auto-Orbit smoothly without interfering with manual dragging
      controls.autoRotate = s.viewportOptions.autoOrbit;
      controls.autoRotateSpeed = 1.4;

      if (activeTracks.length > 0) {
        if (s.activeTrackIndex >= activeTracks.length) {
          s.activeTrackIndex = 0;
          s.floatFrame = 0;
        }
        let curTrack = activeTracks[s.activeTrackIndex];

        if (s.isPlaying) {
          if (s.hitstopRemainingSec > 0) {
            s.hitstopRemainingSec = Math.max(0, s.hitstopRemainingSec - dt);
          } else {
            s.floatFrame += dt * 60 * s.playbackSpeed;
          }
          const isChainMode = activeTracks.length > 1;
          const isLastLink = s.activeTrackIndex === activeTracks.length - 1;

          // Seamless Budokai Chain Combo transition at effectiveCancel -> Frame 0 of next link!
          if (isChainMode && !isLastLink && s.floatFrame >= curTrack.effectiveCancel) {
            const prevTrack = curTrack;
            const overshoot = s.floatFrame - prevTrack.effectiveCancel;
            const nextIdx = s.activeTrackIndex + 1;
            const nextTrack = activeTracks[nextIdx];

            // If this transition isn't an authored exact chainFrom pair (e.g. Randomized or Custom Combo),
            // capture the outgoing skeletal pose & stage position for a silky-smooth cross-fade blend!
            const isExactAuthoredChain = nextTrack.clip.chainFrom?.clipId === prevTrack.clip.id;
            const nextTrackPlan = s.continuityPlan.tracks[nextIdx];
            const nextEffectiveChoreo =
              nextTrackPlan?.effectiveChoreography ?? nextTrack.clip.stageChoreography;
            if (!isExactAuthoredChain) {
              const rawExit =
                lastSolvedFrame ?? sampleSolvedCombatFrame(prevTrack, prevTrack.effectiveCancel);
              transitionFromFrame = alignSolvedFrameHemisphere(rawExit, nextTrack.frames[0]);
              transitionFromStagePos = [prevStagePos[0], prevStagePos[1], prevStagePos[2]];
              transitionFromStageYaw = prevStageYaw;
              const nextStartY = nextEffectiveChoreo?.fighterPos?.[1] ?? 0;
              const isVerticalSkyWarp =
                Math.abs(nextStartY - prevStagePos[1]) > 0.75 ||
                Boolean(nextTrackPlan?.isAdaptiveAirMelee);
              transitionBlendStage = !isVerticalSkyWarp;
              const firstContact = nextTrack.effectiveContacts[0] ?? 12;
              transitionDurationFrames = isVerticalSkyWarp
                ? Math.min(6, Math.max(3, Math.floor(firstContact * 0.45)))
                : Math.min(11, Math.max(7, Math.floor(firstContact * 0.78)));
              transitionTargetTrackId = nextTrack.clip.id;
              transitionTargetTrackIdx = nextIdx;
            } else {
              transitionFromFrame = null;
              transitionDurationFrames = 0;
              transitionBlendStage = false;
            }

            s.activeTrackIndex = nextIdx;
            curTrack = nextTrack;
            s.floatFrame = Math.min(curTrack.effectiveTotalFrames, overshoot);
            s.lastHitKey = '';
            s.firedSfxKeys.clear();
            fighter.resetTrail();
          } else if (s.floatFrame > curTrack.effectiveTotalFrames) {
            transitionFromFrame = null;
            transitionDurationFrames = 0;
            transitionBlendStage = false;
            if (isChainMode) {
              s.activeTrackIndex = 0;
              curTrack = activeTracks[0];
              s.floatFrame = 0;
              s.lastHitKey = '';
              s.lastShockwaveKey = '';
              s.firedSfxKeys.clear();
              fighter.resetTrail();
              dojo.dummyRig.reset();
            } else {
              s.floatFrame = s.floatFrame % Math.max(1, curTrack.effectiveTotalFrames);
              s.lastHitKey = '';
              s.lastShockwaveKey = '';
              s.firedSfxKeys.clear();
              fighter.resetTrail();
              dojo.dummyRig.reset();
            }
          }
        }

        const clampedF = Math.max(0, Math.min(curTrack.effectiveTotalFrames, s.floatFrame));
        const frameInt = Math.round(clampedF);

        // Evaluate deterministic opponent airborne trajectory & adaptive choreography plan
        const trackPlan = s.continuityPlan.tracks[s.activeTrackIndex];
        const choreo = trackPlan?.effectiveChoreography ?? curTrack.clip.stageChoreography;
        const oppSample = sampleOpponentStateAt(s.continuityPlan, s.activeTrackIndex, clampedF);
        const shockKey = oppSample.groundShockwave
          ? `${s.activeTrackIndex}:${frameInt}:${oppSample.groundShockwave}`
          : '';
        const emitShock =
          shockKey && shockKey !== s.lastShockwaveKey ? oppSample.groundShockwave : undefined;
        if (emitShock) s.lastShockwaveKey = shockKey;
        dojo.dummyRig.setDeterministicAirState(
          oppSample.airY,
          oppSample.airVelY,
          oppSample.isAirborne,
          emitShock,
        );

        // Shared 3D Stage Choreography transform (behind-dummy Shunpo, sky chases & adaptive mid-air flash-steps!)
        const evaluatedStage = evaluateStageTransformAtFrame(choreo, clampedF);
        let stagePos: [number, number, number] = evaluatedStage.pos;
        let stageYawDeg = evaluatedStage.yawDeg;

        // Check whether an active seamless cross-fade blend is running on this link
        const isTransitionBlending =
          transitionFromFrame !== null &&
          transitionDurationFrames > 0 &&
          curTrack.clip.id === transitionTargetTrackId &&
          s.activeTrackIndex === transitionTargetTrackIdx &&
          clampedF < transitionDurationFrames;
        const transitionRawU = isTransitionBlending
          ? Math.max(0, Math.min(1, clampedF / transitionDurationFrames))
          : 1;
        const transitionEaseU = transitionRawU * transitionRawU * (3 - 2 * transitionRawU);

        // Smooth stage-glide & shortest-angle yaw interpolation for grounded-to-grounded / sky-to-sky random combos!
        if (isTransitionBlending && transitionBlendStage) {
          stagePos = [
            transitionFromStagePos[0] + (stagePos[0] - transitionFromStagePos[0]) * transitionEaseU,
            transitionFromStagePos[1] + (stagePos[1] - transitionFromStagePos[1]) * transitionEaseU,
            transitionFromStagePos[2] + (stagePos[2] - transitionFromStagePos[2]) * transitionEaseU,
          ];
          const yawDelta = ((((stageYawDeg - transitionFromStageYaw) % 360) + 540) % 360) - 180;
          stageYawDeg = transitionFromStageYaw + yawDelta * transitionEaseU;
        }

        // Detect instant Shunpo / Instant Transmission teleport jump & spawn dual 3D vanish bursts + SFX!
        const stageDist = Math.hypot(
          stagePos[0] - prevStagePos[0],
          stagePos[1] - prevStagePos[1],
          stagePos[2] - prevStagePos[2],
        );
        const yawJump = Math.abs(((((stageYawDeg - prevStageYaw) % 360) + 540) % 360) - 180);
        const suppressWarpDuringGlide = isTransitionBlending && transitionBlendStage;
        if (!suppressWarpDuringGlide && (stageDist > 0.65 || yawJump > 45) && prevTrackId !== '') {
          const isKatanaWarp = curTrack.clip.weaponMode === 'katana' || s.viewportOptions.showSword;
          spawnWarpBurst(prevStagePos, isKatanaWarp);
          spawnWarpBurst(stagePos, isKatanaWarp);
          fighter.resetTrail();
          if (s.isPlaying && s.sfxConfig.enabled) {
            combatAudioEngine.playTeleportShunpo(stagePos[1] > 0.8 || prevStagePos[1] > 0.8);
          }
        }
        prevStagePos = stagePos;
        prevStageYaw = stageYawDeg;
        prevTrackId = curTrack.clip.id;

        fighter.root.position.set(stagePos[0], stagePos[1], stagePos[2]);
        fighter.root.rotation.set(0, (stageYawDeg * Math.PI) / 180, 0);

        let solvedFrame: CombatSolvedFrame = sampleSolvedCombatFrame(curTrack, clampedF);
        let prevSolvedFrame: CombatSolvedFrame = sampleSolvedCombatFrame(
          curTrack,
          Math.max(0, clampedF - 1),
        );
        if (isTransitionBlending && transitionFromFrame) {
          solvedFrame = blendSolvedCombatFrames(
            transitionFromFrame,
            solvedFrame,
            transitionEaseU,
            false,
          );
          const prevRawU = Math.max(0, Math.min(1, (clampedF - 1) / transitionDurationFrames));
          const prevEaseU = prevRawU * prevRawU * (3 - 2 * prevRawU);
          prevSolvedFrame = blendSolvedCombatFrames(
            transitionFromFrame,
            prevSolvedFrame,
            prevEaseU,
            false,
          );
        }
        lastSolvedFrame = solvedFrame;

        const activeLimb = getActiveLimbAtFrame(curTrack, frameInt, s.mirror);
        const phase = computePhaseLabel(curTrack, frameInt);
        const isHeavySequence =
          curTrack.clip.unityRole === 'smash' ||
          curTrack.clip.unityRole === 'finisher' ||
          curTrack.clip.unityRole === 'launcher' ||
          curTrack.clip.unityRole === 'airSmash' ||
          curTrack.clip.unityRole === 'dashAttack';

        fighter.applySolvedFrame(
          solvedFrame,
          activeLimb,
          s.viewportOptions.showTrail,
          phase.isContact,
          isHeavySequence,
        );

        const isBowClip = curTrack.clip.weaponMode === 'reishiBow' || s.viewportOptions.showBow;
        const isPistolClip =
          curTrack.clip.weaponMode === 'dualPistols' || s.viewportOptions.showPistols;
        const isRangedClip = isBowClip || isPistolClip;
        const dummyTargetWorld: [number, number, number] = oppSample.targetWorld;

        // Compute travel-time-led airborne target for ranged weapons (accounts for projectile flight time & opponent vertical velocity!)
        const approxOriginWorld: [number, number, number] = [
          stagePos[0],
          stagePos[1] + 1.35,
          stagePos[2],
        ];
        const projectileSpeedMps = isPistolClip ? 54 : 34;
        const rangedLeadTarget: [number, number, number] =
          oppSample.isAirborne && s.continuityMode !== 'legacy'
            ? predictProjectileIntercept(
                approxOriginWorld,
                dummyTargetWorld,
                oppSample.airVelY,
                projectileSpeedMps,
              )
            : dummyTargetWorld;

        // Procedural upper-body aiming toward airborne opponent for Bow & Dual Pistols!
        // Smoothly blends head, neck, torso, shoulders & arms upward while preserving acrobatics & recovery poses.
        if (
          isRangedClip &&
          !curTrack.clip.isLoop &&
          oppSample.isAirborne &&
          s.continuityMode === 'adaptive'
        ) {
          const lastContactF =
            curTrack.effectiveContacts[curTrack.effectiveContacts.length - 1] ?? 18;
          const rampIn = Math.min(1, clampedF / 4.0);
          const recoveryFade =
            clampedF > lastContactF + 7
              ? Math.max(0.15, 1 - (clampedF - (lastContactF + 7)) / 9)
              : 1.0;
          const airBlend = Math.max(0, Math.min(1, (oppSample.airY - 0.15) / 0.55));
          const aimWeight = rampIn * recoveryFade * airBlend;
          fighter.applyProceduralAimTarget(
            rangedLeadTarget,
            aimWeight,
            isBowClip ? 'bow' : 'pistols',
          );
        }

        // Animate live Quincy Reishi Bowstring tension, nocked glowing arrow & sacred pentacle halo!
        if (s.viewportOptions.showBow) {
          let drawTension = 0.15;
          let isReleaseFlash = false;
          let upcomingStyle: string | undefined;
          for (let ci = 0; ci < curTrack.effectiveContacts.length; ci++) {
            const cf = curTrack.effectiveContacts[ci];
            const distToShot = cf - clampedF;
            if (Math.abs(distToShot) <= 1.35) {
              isReleaseFlash = true;
              drawTension = 0.0;
              upcomingStyle = curTrack.clip.rangedVolley?.find((v) => v.contactIndex === ci)?.style;
              break;
            }
            if (distToShot > 0 && distToShot <= 12) {
              drawTension = Math.max(drawTension, 1 - distToShot / 12);
              upcomingStyle = curTrack.clip.rangedVolley?.find((v) => v.contactIndex === ci)?.style;
            }
          }
          const isLichtAimUp = upcomingStyle === 'lichtRegen' && drawTension > 0.2;
          const aimVec: [number, number, number] = isLichtAimUp
            ? [
                (rangedLeadTarget[0] - stagePos[0]) * 0.25,
                2.8,
                (rangedLeadTarget[2] - stagePos[2]) * 0.35,
              ]
            : [
                rangedLeadTarget[0] - stagePos[0],
                rangedLeadTarget[1] - (stagePos[1] + 1.32),
                rangedLeadTarget[2] - stagePos[2],
              ];
          fighter.updateBowChargeState(
            drawTension,
            isHeavySequence || upcomingStyle === 'heiligCannon' || upcomingStyle === 'lichtRegen',
            isReleaseFlash,
            aimVec,
            now * 0.001,
          );
        }

        // Animate live Dual Shonen Spirit Pistols (target lock, slide blowback recoil, muzzle flash stars & cold recovery!)
        if (s.viewportOptions.showPistols) {
          let leftPulse = 0;
          let rightPulse = 0;
          const lastContactF =
            curTrack.effectiveContacts[curTrack.effectiveContacts.length - 1] ?? 18;
          // During post-finisher aura-farm recovery (> lastContact + 8f), let pistols follow natural arm/smoke-blow pose!
          const aimBlend =
            curTrack.clip.isLoop
              ? 0.45
              : clampedF > lastContactF + 7
                ? Math.max(0.05, 1 - (clampedF - (lastContactF + 7)) / 7)
                : 0.92;
          for (let ci = 0; ci < curTrack.effectiveContacts.length; ci++) {
            const cf = curTrack.effectiveContacts[ci];
            const dtF = clampedF - cf;
            if (dtF >= -0.6 && dtF <= 3.6) {
              const pulse = Math.max(0, 1 - Math.abs(dtF - 0.35) / 3.4);
              const vSpec = curTrack.clip.rangedVolley?.find((v) => v.contactIndex === ci);
              const rawHand =
                vSpec?.hand ??
                (curTrack.clip.limbs[Math.min(ci, curTrack.clip.limbs.length - 1)] === 'LH'
                  ? 'L'
                  : 'R');
              const effHand =
                s.mirror && rawHand !== 'both' ? (rawHand === 'L' ? 'R' : 'L') : rawHand;
              if (effHand === 'L' || effHand === 'both') leftPulse = Math.max(leftPulse, pulse);
              if (effHand === 'R' || effHand === 'both') rightPulse = Math.max(rightPulse, pulse);
            }
          }
          fighter.updateDualPistolsState(
            leftPulse,
            rightPulse,
            rangedLeadTarget,
            aimBlend,
            isHeavySequence || curTrack.clip.unityRole === 'finisher',
            now * 0.001,
          );
        }

        // Compute live forward reach (+Z) & instantaneous limb velocity (m/s)
        const curPt = solvedFrame.strikeWorldPos[activeLimb];
        const prevPt = prevSolvedFrame.strikeWorldPos[activeLimb];
        const speedMps =
          Math.hypot(curPt[0] - prevPt[0], curPt[1] - prevPt[1], curPt[2] - prevPt[2]) * 60;

        // Trigger Sparring Dummy recoil & Frame-Synced Procedural Combat SFX!
        if (!curTrack.clip.isLoop) {
          const swordLimb: LimbCode = s.mirror ? 'LH' : 'RH';
          const canPlaySfx = s.isPlaying && s.sfxConfig.enabled;

          // Quincy Reishi Bow summon chime on opening Quincy clips
          if (
            canPlaySfx &&
            isBowClip &&
            (curTrack.clip.id === 'quincy_01' ||
              curTrack.clip.id === 'quincy_v01' ||
              curTrack.clip.id === 'quincy_b01' ||
              curTrack.clip.id === 'quincy_h01') &&
            clampedF >= 1 &&
            clampedF <= 4
          ) {
            const bowDrawKey = `bowmanifest:${s.activeTrackIndex}:${curTrack.clip.id}`;
            if (!s.firedSfxKeys.has(bowDrawKey)) {
              s.firedSfxKeys.add(bowDrawKey);
              combatAudioEngine.playBowManifest();
            }
          }

          // Dual Pistol metallic slide-rack ("CHK-CHK!") on Gunslinger combo openers
          if (
            canPlaySfx &&
            isPistolClip &&
            (curTrack.clip.id === 'gun_01' ||
              curTrack.clip.id === 'gun_v01' ||
              curTrack.clip.id === 'gun_b01') &&
            clampedF >= 1 &&
            clampedF <= 4
          ) {
            const cockKey = `guncock:${s.activeTrackIndex}:${curTrack.clip.id}`;
            if (!s.firedSfxKeys.has(cockKey)) {
              s.firedSfxKeys.add(cockKey);
              combatAudioEngine.playGunCock();
            }
          }

          // Iaido katana draw sound on Bleach / Celestial Bankai opening draws
          if (
            canPlaySfx &&
            s.viewportOptions.showSword &&
            (curTrack.clip.id === 'bleach_01' ||
              curTrack.clip.id === 'bleach_h1' ||
              curTrack.clip.id === 'aura_swd_01' ||
              curTrack.clip.id === 'crimson_swd_01' ||
              curTrack.clip.id === 'cyclone_swd_01' ||
              curTrack.clip.id === 'warp_swd_01' ||
              curTrack.clip.id === 'warp_swd_v01') &&
            clampedF >= 1 &&
            clampedF <= 4
          ) {
            const drawKey = `draw:${s.activeTrackIndex}:${curTrack.clip.id}`;
            if (!s.firedSfxKeys.has(drawKey)) {
              s.firedSfxKeys.add(drawKey);
              combatAudioEngine.playSwordDraw();
            }
          }

          for (let ci = 0; ci < curTrack.effectiveContacts.length; ci++) {
            const cf = curTrack.effectiveContacts[ci];
            const hitLimb = mirrorLimbCode(
              curTrack.clip.limbs[Math.min(ci, curTrack.clip.limbs.length - 1)] ?? 'RH',
              s.mirror,
            );
            const isKatanaStrike =
              !isRangedClip &&
              s.viewportOptions.showSword &&
              (hitLimb === swordLimb || isHeavySequence);
            const volleySpec = curTrack.clip.rangedVolley?.find((v) => v.contactIndex === ci);

            // Anticipation / Bow Draw Hum / Attack Whoosh or Katana Slash before impact
            if (isBowClip) {
              if (canPlaySfx && clampedF >= Math.max(1, cf - 6.0) && clampedF < cf - 2.0) {
                const bowPullKey = `bowpull:${s.activeTrackIndex}:${curTrack.clip.id}:${cf}`;
                if (!s.firedSfxKeys.has(bowPullKey)) {
                  s.firedSfxKeys.add(bowPullKey);
                  combatAudioEngine.playBowDraw(
                    isHeavySequence ||
                      volleySpec?.style === 'heiligCannon' ||
                      volleySpec?.style === 'lichtRegen',
                  );
                }
              }
            } else if (!isPistolClip && canPlaySfx && clampedF >= Math.max(1, cf - 3.2) && clampedF < cf - 0.5) {
              const swingKey = `swing:${s.activeTrackIndex}:${curTrack.clip.id}:${cf}`;
              if (!s.firedSfxKeys.has(swingKey)) {
                s.firedSfxKeys.add(swingKey);
                const intensity = isHeavySequence ? 1.25 : 0.95;
                if (isKatanaStrike) {
                  const isGetsuga =
                    curTrack.clip.unityRole === 'finisher' ||
                    curTrack.clip.id.includes('h4') ||
                    curTrack.clip.id.includes('h5');
                  combatAudioEngine.playKatanaSlash(intensity, isHeavySequence, isGetsuga);
                } else {
                  combatAudioEngine.playWhoosh(intensity, isHeavySequence);
                }
              }
            }

            // Exact contact frame hit recoil + impact SFX (or Quincy Arrow / Dual Pistol Tracer Launch!)
            const hitKey = `${s.activeTrackIndex}:${curTrack.clip.id}:${cf}`;
            if (Math.abs(clampedF - cf) <= 0.65 && s.lastHitKey !== hitKey) {
              s.lastHitKey = hitKey;

              const volleyStyle: CombatRangedVolleyStyle =
                volleySpec?.style ??
                (isPistolClip
                  ? curTrack.clip.unityRole === 'finisher'
                    ? 'twinCannon'
                    : isHeavySequence
                      ? 'dualCrossShot'
                      : 'pistolShot'
                  : curTrack.clip.unityRole === 'finisher'
                    ? 'lichtRegen'
                    : isHeavySequence
                      ? 'tripleFan'
                      : 'single');

              if (canPlaySfx) {
                const impactKey = `impact:${hitKey}`;
                if (!s.firedSfxKeys.has(impactKey)) {
                  s.firedSfxKeys.add(impactKey);
                  if (isPistolClip) {
                    combatAudioEngine.playGunshot(volleyStyle, isHeavySequence);
                    combatAudioEngine.playImpact(
                      curTrack.clip.unityRole,
                      hitLimb,
                      Math.max(11, speedMps),
                      false,
                    );
                  } else if (isBowClip) {
                    combatAudioEngine.playBowRelease(
                      volleyStyle === 'pistolShot' ||
                        volleyStyle === 'dualCrossShot' ||
                        volleyStyle === 'gunKataBarrage' ||
                        volleyStyle === 'twinCannon'
                        ? 'single'
                        : volleyStyle,
                    );
                    combatAudioEngine.playImpact(
                      curTrack.clip.unityRole,
                      hitLimb,
                      Math.max(10, speedMps),
                      false,
                    );
                  } else {
                    combatAudioEngine.playImpact(
                      curTrack.clip.unityRole,
                      hitLimb,
                      Math.max(8, speedMps),
                      isKatanaStrike,
                    );
                  }
                }
              }

              // Launch actual 3D glowing Reishi Spirit Arrows or Dual Pistol Tracer Bolts toward travel-time-led target!
              if (isPistolClip) {
                const leftMuzzle = fighter.getPistolMuzzleWorld('L') ?? [
                  stagePos[0] + 0.25,
                  stagePos[1] + 1.32,
                  stagePos[2] + 0.45,
                ];
                const rightMuzzle = fighter.getPistolMuzzleWorld('R') ?? [
                  stagePos[0] - 0.25,
                  stagePos[1] + 1.32,
                  stagePos[2] + 0.45,
                ];
                const rawHand =
                  volleySpec?.hand ?? (hitLimb === 'LH' ? 'L' : 'R');
                const effHand: 'L' | 'R' | 'both' =
                  s.mirror && rawHand !== 'both' ? (rawHand === 'L' ? 'R' : 'L') : rawHand;
                const muzzleRef = effHand === 'L' ? leftMuzzle : rightMuzzle;
                const shotTarget =
                  oppSample.isAirborne && s.continuityMode !== 'legacy'
                    ? predictProjectileIntercept(muzzleRef, dummyTargetWorld, oppSample.airVelY, 54)
                    : dummyTargetWorld;
                spawnReishiVolley(
                  muzzleRef,
                  shotTarget,
                  volleyStyle,
                  volleySpec?.arrowCount,
                  volleySpec?.colorHex,
                  { left: leftMuzzle, right: rightMuzzle, hand: effHand },
                );
              } else if (isBowClip) {
                const origin = fighter.getBowReleaseOriginWorld() ?? [
                  stagePos[0],
                  stagePos[1] + 1.38,
                  stagePos[2] + 0.45,
                ];
                const shotTarget =
                  oppSample.isAirborne && s.continuityMode !== 'legacy'
                    ? predictProjectileIntercept(origin, dummyTargetWorld, oppSample.airVelY, 34)
                    : dummyTargetWorld;
                spawnReishiVolley(
                  origin,
                  shotTarget,
                  volleyStyle,
                  volleySpec?.arrowCount,
                  volleySpec?.colorHex,
                );
              }

              if (s.isPlaying) {
                // Anime impact hitstop micro-freeze & damped camera shake
                if (s.viewportOptions.hitstop) {
                  s.hitstopRemainingSec =
                    curTrack.clip.unityRole === 'finisher'
                      ? 0.068
                      : isHeavySequence
                        ? 0.052
                        : 0.028;
                }
                if (s.viewportOptions.cameraShake) {
                  s.shakeIntensity = Math.max(
                    s.shakeIntensity,
                    curTrack.clip.unityRole === 'finisher'
                      ? 0.095
                      : isHeavySequence
                        ? 0.065
                        : 0.032,
                  );
                }
                s.onImpactHit?.({
                  isHeavy: isHeavySequence,
                  isKatana: isKatanaStrike || isRangedClip,
                  isFinisher: curTrack.clip.unityRole === 'finisher',
                });
              }

              if (s.viewportOptions.showDummy) {
                const rawHitPos = solvedFrame.strikeWorldPos[hitLimb];
                const swordTip =
                  !isRangedClip && s.viewportOptions.showSword && hitLimb === swordLimb
                    ? fighter.getSwordTipWorld()
                    : null;
                const hitPos: [number, number, number] = isRangedClip
                  ? [0, 1.18, 1.08]
                  : swordTip
                    ? [
                        swordTip[0] * 0.55,
                        Math.max(0.55, Math.min(1.65, swordTip[1] - stagePos[1])),
                        1.08,
                      ]
                    : rawHitPos;
                const heavyBoost = isHeavySequence ? 1.35 : 0.92;
                const fromBehind = Math.abs(stageYawDeg) > 90;
                const attackYawRad = isRangedClip
                  ? Math.atan2(0 - stagePos[0], 1.18 - stagePos[2])
                  : (stageYawDeg * Math.PI) / 180;
                dojo.dummyRig.triggerHit(
                  hitPos,
                  heavyBoost,
                  isKatanaStrike || isRangedClip,
                  fromBehind,
                  attackYawRad,
                );
              }
            }
          }

          // Airborne jump takeoff & landing footsteps
          if (canPlaySfx && curTrack.clip.jumpArc) {
            const { takeoffFrame, landFrame } = curTrack.clip.jumpArc;
            if (Math.abs(clampedF - takeoffFrame) <= 0.7) {
              const tk = `takeoff:${s.activeTrackIndex}:${curTrack.clip.id}`;
              if (!s.firedSfxKeys.has(tk)) {
                s.firedSfxKeys.add(tk);
                combatAudioEngine.playFootstep(false);
              }
            }
            if (Math.abs(clampedF - landFrame) <= 0.7) {
              const lk = `land:${s.activeTrackIndex}:${curTrack.clip.id}`;
              if (!s.firedSfxKeys.has(lk)) {
                s.firedSfxKeys.add(lk);
                combatAudioEngine.playFootstep(true);
              }
            }
          }

          // Chiburi / Finisher spiritual-pressure recovery chime
          if (
            canPlaySfx &&
            (curTrack.clip.unityRole === 'finisher' ||
              curTrack.clip.id === 'bleach_h4' ||
              curTrack.clip.id === 'bleach_h5') &&
            Math.abs(clampedF - curTrack.effectiveRecover) <= 0.75
          ) {
            const ak = `aura:${s.activeTrackIndex}:${curTrack.clip.id}`;
            if (!s.firedSfxKeys.has(ak)) {
              s.firedSfxKeys.add(ak);
              combatAudioEngine.playAuraChiburi(s.viewportOptions.showSword);
            }
          }
        }

        // Emit HUD & timeline updates smoothly (~30Hz when playing, immediate when paused/scrubbed)
        if (!s.isPlaying || now - s.lastEmitTime >= 32) {
          s.lastEmitTime = now;
          prevExternalRef.current = {
            trackIdx: s.activeTrackIndex,
            frame: clampedF,
            tracksRef: s.tracks,
          };
          s.onFrameAdvance(s.activeTrackIndex, clampedF, {
            activeTrackIndex: s.activeTrackIndex,
            clipName: curTrack.clip.clipName,
            currentFrame: frameInt,
            totalFrames: curTrack.effectiveTotalFrames,
            strikingLimb: activeLimb,
            forwardReachM: curPt[2],
            limbVelocityMps: speedMps,
            phaseLabel: phase.label,
            isContact: phase.isContact,
          });
        }
      }

      // Update Sparring Dummy spring-damper recoil, airborne launch physics & shockwave
      dojo.dummyRig.update(dt);

      // Animate Shunpo vanish-warp bursts
      for (const slot of warpPool) {
        if (slot.progress < 1) {
          slot.progress = Math.min(1, slot.progress + dt * 4.4);
          const fade = 1 - slot.progress;
          slot.pillar.scale.set(1 + slot.progress * 1.4, 1 + slot.progress * 0.45, 1 + slot.progress * 1.4);
          slot.pillarMat.opacity = fade * fade * 0.85;
          slot.ring.scale.setScalar(0.5 + slot.progress * 3.8);
          slot.ringMat.opacity = fade * 0.95;
          if (slot.progress >= 1) slot.group.visible = false;
        }
      }

      // Animate flying glowing Quincy Reishi Spirit Arrows!
      for (const a of arrowPool) {
        if (!a.active) continue;
        if (a.delay > 0) {
          a.delay -= dt;
          if (a.delay <= 0) {
            a.group.visible = true;
          }
          continue;
        }
        a.progress = Math.min(1, a.progress + dt / Math.max(0.04, a.duration));
        a.group.position.lerpVectors(a.start, a.end, a.progress);
        _vArrowDir.subVectors(a.end, a.start);
        if (_vArrowDir.lengthSq() > 1e-5) {
          _vArrowLook.copy(a.group.position).add(_vArrowDir);
          a.group.lookAt(_vArrowLook);
        }
        if (a.progress >= 1) {
          if (!a.impacted) {
            a.impacted = true;
            spawnQuincyImpactBurst(a.end, a.burstColor, a.burstScale);
          }
          a.active = false;
          a.group.visible = false;
        }
      }

      // Animate Quincy Cross Reishi Impact Bursts on the dummy!
      for (const b of quincyBurstPool) {
        if (b.progress < 1) {
          b.progress = Math.min(1, b.progress + dt * 3.8);
          const fade = 1 - b.progress;
          b.cross.scale.setScalar((0.35 + b.progress * 1.65) * b.baseScale);
          b.cross.rotation.z += dt * 4.5;
          b.starMat.opacity = fade * fade * 0.95;
          b.ring.scale.setScalar((0.45 + b.progress * 3.2) * b.baseScale);
          b.ring.lookAt(camera.position);
          b.ringMat.opacity = fade * 0.92;
          if (b.progress >= 1) b.group.visible = false;
        }
      }

      // Smooth camera preset interpolation + dynamic sky/ranged framing when stage choreography is active
      if (cameraGoalRef.current.active) {
        const lerpAlpha = 1 - Math.exp(-7.5 * dt);
        camera.position.lerp(cameraGoalRef.current.pos, lerpAlpha);
        controls.target.lerp(cameraGoalRef.current.target, lerpAlpha);
        if (
          camera.position.distanceToSquared(cameraGoalRef.current.pos) < 0.0004 &&
          controls.target.distanceToSquared(cameraGoalRef.current.target) < 0.0004
        ) {
          cameraGoalRef.current.active = false;
        }
      } else if (activeTracks.length > 0) {
        const safeIdx = Math.min(s.activeTrackIndex, activeTracks.length - 1);
        const curClip = activeTracks[safeIdx]?.clip;
        const curPlan = s.continuityPlan.tracks[safeIdx];
        const dummyAirY = dojo.dummyRig.getAirHeight();
        const fighterY = fighter.root.position.y;
        const hasDynamicFraming =
          Boolean(curClip?.stageChoreography) ||
          Boolean(curPlan?.effectiveChoreography) ||
          dummyAirY > 0.25 ||
          fighterY > 0.25;
        if (hasDynamicFraming && curClip) {
          const isRangedStyle =
            curClip.weaponMode === 'reishiBow' || curClip.weaponMode === 'dualPistols';
          const focusX = fighter.root.position.x * (isRangedStyle ? 0.42 : 0.25);
          const focusY =
            (isRangedStyle ? 1.02 : 1.05) +
            Math.max(dummyAirY, fighterY) * (isRangedStyle ? 0.56 : 0.68);
          const focusZ = isRangedStyle ? (fighter.root.position.z + 1.18) * 0.48 : 1.15;
          const trackAlpha = 1 - Math.exp(-5.0 * dt);
          controls.target.x += (focusX - controls.target.x) * trackAlpha;
          controls.target.y += (focusY - controls.target.y) * trackAlpha;
          controls.target.z += (focusZ - controls.target.z) * trackAlpha;
        }
      }

      controls.update();

      // Apply non-destructive damped camera impact shake (restored immediately after render so OrbitControls stays clean)
      let appliedShake = false;
      if (s.shakeIntensity > 0.001 && s.viewportOptions.cameraShake) {
        s.shakePhase += dt * 72;
        const mag = s.shakeIntensity;
        shakeOffset.set(
          Math.sin(s.shakePhase * 1.13) * mag,
          Math.cos(s.shakePhase * 1.47) * mag * 0.85,
          Math.sin(s.shakePhase * 0.89) * mag * 0.45,
        );
        camera.position.add(shakeOffset);
        appliedShake = true;
        s.shakeIntensity = Math.max(0, s.shakeIntensity - dt * 0.52);
      } else {
        s.shakeIntensity = 0;
      }

      renderer.render(scene, camera);

      if (appliedShake) {
        camera.position.sub(shakeOffset);
      }

      afterDraw(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.removeEventListener('start', cancelGoal);
      controls.dispose();
      fighter.dispose();
      dojo.dispose();
      warpPillarGeo.dispose();
      warpRingGeo.dispose();
      arrowShaftGeo.dispose();
      arrowAuraGeo.dispose();
      arrowTipGeo.dispose();
      arrowFletchGeo.dispose();
      crossBarGeo.dispose();
      burstRingGeo.dispose();
      for (const slot of warpPool) {
        slot.pillarMat.dispose();
        slot.ringMat.dispose();
      }
      for (const a of arrowPool) {
        a.coreMat.dispose();
        a.auraMat.dispose();
      }
      for (const b of quincyBurstPool) {
        b.starMat.dispose();
        b.ringMat.dispose();
      }
      envTex.dispose();
      pmrem.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost, false);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      fighterRef.current = null;
      dojoRef.current = null;
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full select-none overflow-hidden bg-[#121626]"
    />
  );
};
