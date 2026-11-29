import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  BurstClashType,
  BurstFighterStance,
  BurstZoneMatchupSpec,
  resolveMatchupClip,
} from './burstZoneMatchups';
import { combatAudioEngine, CombatSfxConfig } from './combatAudioEngine';
import { CombatClipSpec, CombatSolvedFrame, CombatSolvedTrack } from './combatRigSpec';
import { RandomizerWeaponClass } from './comboRandomizer';
import { buildShonenFighterRig, FighterRigInstance } from './fighterRig';

export type BurstZonePhase = 'intro_clash' | 'clash_duel' | 'finisher' | 'ko_aura';
export type BurstZonePlayMode = 'showcase' | 'qte';
export type BurstQteDifficulty = 'casual' | 'shonen' | 'zhard';
export type BurstCameraStyle = 'director' | 'side25d' | 'orbit360';
export type BurstShowcaseWinner = 'alternate' | 'hero' | 'rival';
export type BurstImpactFlashTone = 'hero' | 'rival' | 'gold' | 'finisher';
export type BurstRankGrade = 'S+' | 'S' | 'A' | 'B' | 'C';

export interface BurstZoneHudState {
  phase: BurstZonePhase;
  roundIndex: number;
  totalRounds: number;
  roundLabel: string;
  clashType: BurstClashType;
  /** Tug-of-war gauge: -100 (Rival wins) .. 0 (deadlock) .. +100 (Hero wins) */
  tugGauge: number;
  /** Normalized progress through active duel rounds (0..1) */
  duelProgress: number;
  /** Number of player QTE inputs registered in current clash */
  mashCount: number;
  /** Total rapid clashes / deflections landed in this Burst Zone sequence */
  clashHitCount: number;
  /** Number of timed Perfect Clashes landed in QTE mode */
  perfectClashCount: number;
  /** True during the golden hitstop counter window in QTE mode */
  inPerfectWindow: boolean;
  /** Monotonic nonce fired when a Perfect Clash triggers */
  lastPerfectNonce: number;
  lastPerfectLabel: string;
  /** Monotonic nonce fired on heavy sakuga impact frames */
  impactFlashNonce: number;
  impactFlashTone: BurstImpactFlashTone;
  /** Peak player mashes per second in QTE mode */
  peakCps: number;
  /** Arcade performance rank computed on duel finish */
  grade: BurstRankGrade;
  /** True during the decisive finisher slow-mo shatter */
  inSlowMo: boolean;
  /** Normalized hyperspace speed intensity (0..1) for radial speed-line vignette */
  vortexIntensity: number;
  /** Winner once finisher / ko_aura begins */
  winner: 'hero' | 'rival' | null;
  finisherTitle: string;
  finisherTagline: string;
}

interface BurstZoneViewport3DProps {
  matchup: BurstZoneMatchupSpec;
  solvedTrackMap: Map<string, CombatSolvedTrack>;
  allClips: CombatClipSpec[];
  playMode: BurstZonePlayMode;
  qteDifficulty?: BurstQteDifficulty;
  cameraStyle?: BurstCameraStyle;
  showcaseWinnerMode?: BurstShowcaseWinner;
  isPlaying: boolean;
  playbackSpeed: number;
  mirror: boolean;
  sfxConfig: CombatSfxConfig;
  autoOrbit: boolean;
  restartNonce: number;
  mashPulseNonce: number;
  onStateUpdate: (hud: BurstZoneHudState) => void;
}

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

function sampleTrackFrame(track: CombatSolvedTrack, normT: number): CombatSolvedFrame {
  const total = Math.max(1, track.frames.length - 1);
  const idx = clamp(Math.round(clamp(normT, 0, 1) * total), 0, total);
  return track.frames[idx];
}

function equipFighterWeapon(
  rig: FighterRigInstance,
  weapon: RandomizerWeaponClass,
  mirror: boolean,
): void {
  rig.setSwordMode(weapon === 'sword', mirror ? 'L' : 'R');
  rig.setBowMode(weapon === 'bow', mirror ? 'R' : 'L');
  rig.setPistolsMode(weapon === 'pistols');
  rig.resetTrail();
}

interface SparkItem {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface ProjectileItem {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  isArrow: boolean;
}

interface WarpPillarItem {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface ShockRingItem {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  maxScale: number;
}

export const BurstZoneViewport3D: React.FC<BurstZoneViewport3DProps> = ({
  matchup,
  solvedTrackMap,
  allClips,
  playMode,
  qteDifficulty = 'shonen',
  cameraStyle = 'director',
  showcaseWinnerMode = 'alternate',
  isPlaying,
  playbackSpeed,
  mirror,
  sfxConfig,
  autoOrbit,
  restartNonce,
  mashPulseNonce,
  onStateUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Latest props mirror for RAF loop (avoids tearing down WebGL on prop updates)
  const propsRef = useRef({
    matchup,
    solvedTrackMap,
    allClips,
    playMode,
    qteDifficulty,
    cameraStyle,
    showcaseWinnerMode,
    isPlaying,
    playbackSpeed,
    mirror,
    sfxConfig,
    autoOrbit,
    onStateUpdate,
  });
  propsRef.current = {
    matchup,
    solvedTrackMap,
    allClips,
    playMode,
    qteDifficulty,
    cameraStyle,
    showcaseWinnerMode,
    isPlaying,
    playbackSpeed,
    mirror,
    sfxConfig,
    autoOrbit,
    onStateUpdate,
  };

  // Internal mutable state synced with React nonces
  const restartRequestedRef = useRef(true);
  const lastRestartNonceRef = useRef(restartNonce);
  const lastMatchupIdRef = useRef(matchup.id);
  const lastPlayModeRef = useRef(playMode);
  const pendingMashesRef = useRef(0);
  const lastMashNonceRef = useRef(mashPulseNonce);
  const weaponSyncDirtyRef = useRef(true);
  const lastWeaponSigRef = useRef(`${matchup.weaponA}_${matchup.weaponB}_${mirror}`);

  if (
    restartNonce !== lastRestartNonceRef.current ||
    matchup.id !== lastMatchupIdRef.current ||
    playMode !== lastPlayModeRef.current
  ) {
    lastRestartNonceRef.current = restartNonce;
    lastMatchupIdRef.current = matchup.id;
    lastPlayModeRef.current = playMode;
    restartRequestedRef.current = true;
  }

  const nextWeaponSig = `${matchup.weaponA}_${matchup.weaponB}_${mirror}`;
  if (nextWeaponSig !== lastWeaponSigRef.current) {
    lastWeaponSigRef.current = nextWeaponSig;
    weaponSyncDirtyRef.current = true;
  }

  if (mashPulseNonce !== lastMashNonceRef.current) {
    const delta = Math.max(0, mashPulseNonce - lastMashNonceRef.current);
    lastMashNonceRef.current = mashPulseNonce;
    pendingMashesRef.current += delta;
  }

  // Sync audio config immediately
  useEffect(() => {
    combatAudioEngine.setConfig(sfxConfig);
  }, [sfxConfig]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const disposables: Array<{ dispose: () => void }> = [];

    // 1. Renderer & Scene
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 600);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070812);
    scene.fog = new THREE.FogExp2(0x070812, 0.036);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    // 2. Camera & OrbitControls
    const camera = new THREE.PerspectiveCamera(
      44,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      90,
    );
    camera.position.set(4.1, 2.0, 2.2);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 2.0;
    controls.maxDistance = 14.0;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.target.set(0, 1.25, 0);

    let userDraggingCamera = false;
    let manualOrbitHoldSec = 0;
    const onControlStart = () => {
      userDraggingCamera = true;
      manualOrbitHoldSec = 4.0;
    };
    const onControlEnd = () => {
      userDraggingCamera = false;
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('end', onControlEnd);

    // 3. Dramatic Shonen 3-Point + Duel Rim Lighting
    const hemiLight = new THREE.HemisphereLight(0xb8d4ff, 0x161224, 0.85);
    scene.add(hemiLight);

    const keyDir = new THREE.DirectionalLight(0xfff6e8, 2.15);
    keyDir.position.set(5.5, 9.5, 4.5);
    keyDir.castShadow = true;
    keyDir.shadow.mapSize.set(1024, 1024);
    keyDir.shadow.camera.near = 1;
    keyDir.shadow.camera.far = 26;
    keyDir.shadow.camera.left = -6;
    keyDir.shadow.camera.right = 6;
    keyDir.shadow.camera.top = 6;
    keyDir.shadow.camera.bottom = -6;
    keyDir.shadow.bias = -0.0005;
    scene.add(keyDir);

    const heroRimLight = new THREE.PointLight(0xf97316, 4.5, 11, 1.6);
    heroRimLight.position.set(-2.2, 2.2, -3.2);
    scene.add(heroRimLight);

    const rivalRimLight = new THREE.PointLight(0xf43f5e, 4.5, 11, 1.6);
    rivalRimLight.position.set(2.2, 2.2, 3.2);
    scene.add(rivalRimLight);

    const clashCoreLight = new THREE.PointLight(0xffffff, 0, 12, 1.4);
    clashCoreLight.position.set(0, 1.35, 0);
    scene.add(clashCoreLight);

    // 4. Hyperspace Battle Arena Floor & Energy Ring
    const arenaGroup = new THREE.Group();
    scene.add(arenaGroup);

    const floorGeo = new THREE.CircleGeometry(10.5, 64);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0d101d,
      roughness: 0.42,
      metalness: 0.35,
    });
    disposables.push(floorGeo, floorMat);
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    arenaGroup.add(floorMesh);

    // Glowing Concentric Energy Rings on floor
    const ringRadii = [1.35, 2.75, 4.5, 7.2];
    const arenaRingMats: THREE.MeshBasicMaterial[] = [];
    ringRadii.forEach((rad, i) => {
      const rGeo = new THREE.RingGeometry(rad - 0.025, rad + 0.025, 64);
      rGeo.rotateX(-Math.PI / 2);
      const rMat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xf97316 : 0xf43f5e,
        transparent: true,
        opacity: i === 0 ? 0.45 : 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      disposables.push(rGeo, rMat);
      arenaRingMats.push(rMat);
      const mesh = new THREE.Mesh(rGeo, rMat);
      mesh.position.y = 0.008 + i * 0.001;
      arenaGroup.add(mesh);
    });

    // Subtle radial speed spokes etched onto floor
    const spokeGeo = new THREE.PlaneGeometry(0.025, 8.2);
    spokeGeo.rotateX(-Math.PI / 2);
    const spokeMat = new THREE.MeshBasicMaterial({
      color: 0x3b486b,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    disposables.push(spokeGeo, spokeMat);
    for (let i = 0; i < 16; i++) {
      const spoke = new THREE.Mesh(spokeGeo, spokeMat);
      const a = (i / 16) * Math.PI * 2;
      spoke.position.set(Math.sin(a) * 4.5, 0.006, Math.cos(a) * 4.5);
      spoke.rotation.y = a;
      arenaGroup.add(spoke);
    }

    // 4b. Levitating Ki-Pressure Arena Rubble Shards (14 orbiting floating rock chunks)
    interface LevitatingRockItem {
      mesh: THREE.Mesh;
      angle: number;
      radius: number;
      baseY: number;
      bobFreq: number;
      orbitSpeed: number;
      rotSpeed: THREE.Vector3;
    }
    const levRockGeo = new THREE.DodecahedronGeometry(0.16, 0);
    const levRockMat = new THREE.MeshStandardMaterial({
      color: 0x1b2136,
      roughness: 0.72,
      metalness: 0.25,
      emissive: 0x1e2948,
      emissiveIntensity: 0.35,
    });
    disposables.push(levRockGeo, levRockMat);
    const levitatingRocks: LevitatingRockItem[] = [];
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(levRockGeo, levRockMat);
      const s = 0.55 + (i % 5) * 0.28;
      mesh.scale.set(s * 1.15, s * 0.72, s);
      const angle = (i / 14) * Math.PI * 2 + (i % 3) * 0.19;
      const radius = 3.8 + (i % 4) * 1.15;
      const baseY = 0.45 + ((i * 0.61) % 2.9);
      mesh.position.set(Math.cos(angle) * radius, baseY, Math.sin(angle) * radius);
      arenaGroup.add(mesh);
      levitatingRocks.push({
        mesh,
        angle,
        radius,
        baseY,
        bobFreq: 1.4 + (i % 4) * 0.45,
        orbitSpeed: (i % 2 === 0 ? 1 : -1) * (0.18 + (i % 3) * 0.09),
        rotSpeed: new THREE.Vector3(0.6 + (i % 3) * 0.4, 0.9 + (i % 4) * 0.35, 0.5),
      });
    }

    // 4c. Persistent Shattered Ground Crater Decal (stamps under defeated fighter on ground slam!)
    const craterGroup = new THREE.Group();
    craterGroup.visible = false;
    scene.add(craterGroup);
    const craterCoreGeo = new THREE.CircleGeometry(0.95, 28);
    craterCoreGeo.rotateX(-Math.PI / 2);
    const craterCoreMat = new THREE.MeshBasicMaterial({
      color: 0x05060c,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const craterRingGeo = new THREE.RingGeometry(0.68, 1.38, 28);
    craterRingGeo.rotateX(-Math.PI / 2);
    const craterRingMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const craterCrackGeo = new THREE.PlaneGeometry(0.055, 1.75);
    craterCrackGeo.rotateX(-Math.PI / 2);
    const craterCrackMat = new THREE.MeshBasicMaterial({
      color: 0xffd27d,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposables.push(
      craterCoreGeo,
      craterCoreMat,
      craterRingGeo,
      craterRingMat,
      craterCrackGeo,
      craterCrackMat,
    );
    const craterCoreMesh = new THREE.Mesh(craterCoreGeo, craterCoreMat);
    craterCoreMesh.position.y = 0.011;
    const craterRingMesh = new THREE.Mesh(craterRingGeo, craterRingMat);
    craterRingMesh.position.y = 0.014;
    craterGroup.add(craterCoreMesh, craterRingMesh);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + (i % 2) * 0.14;
      const crack = new THREE.Mesh(craterCrackGeo, craterCrackMat);
      crack.position.set(Math.sin(a) * 0.88, 0.016, Math.cos(a) * 0.88);
      crack.rotation.y = a;
      crack.scale.set(0.8 + (i % 3) * 0.28, 1, 0.72 + (i % 2) * 0.45);
      craterGroup.add(crack);
    }

    // 5. Hyperspace Speed-Line Vortex Cylinder (84 pooled rushing energy streaks!)
    const vortexGroup = new THREE.Group();
    scene.add(vortexGroup);
    const SPEED_LINE_COUNT = 84;
    const speedLineGeo = new THREE.CylinderGeometry(0.012, 0.012, 1.0, 5);
    speedLineGeo.rotateX(Math.PI / 2);
    disposables.push(speedLineGeo);

    interface SpeedLineEntry {
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicMaterial;
      angle: number;
      radius: number;
      y: number;
      zOffset: number;
      speed: number;
      baseLen: number;
      sideFlag: 0 | 1;
    }
    const speedLines: SpeedLineEntry[] = [];
    for (let i = 0; i < SPEED_LINE_COUNT; i++) {
      const sideFlag: 0 | 1 = i % 2 === 0 ? 0 : 1;
      const mat = new THREE.MeshBasicMaterial({
        color: sideFlag === 0 ? 0xf97316 : 0xf43f5e,
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      disposables.push(mat);
      const mesh = new THREE.Mesh(speedLineGeo, mat);
      const angle = (i / SPEED_LINE_COUNT) * Math.PI * 2 + (i % 7) * 0.13;
      const radius = 5.6 + (i % 5) * 1.15;
      const y = 0.55 + ((i * 1.37) % 5.4);
      const baseLen = 2.4 + (i % 4) * 1.35;
      const zOffset = ((i * 2.13) % 24) - 12;
      mesh.scale.set(1, 1, baseLen);
      vortexGroup.add(mesh);
      speedLines.push({
        mesh,
        mat,
        angle,
        radius,
        y,
        zOffset,
        speed: 14 + (i % 6) * 4.5,
        baseLen,
        sideFlag,
      });
    }

    // 6. Hero & Rival Shonen Fighters + Twin Spinning Ground Aura Halos
    const stagePivot = new THREE.Group();
    scene.add(stagePivot);

    const actorGroupA = new THREE.Group();
    const actorGroupB = new THREE.Group();
    stagePivot.add(actorGroupA, actorGroupB);

    const heroRig = buildShonenFighterRig('hero');
    const rivalRig = buildShonenFighterRig('rival');
    actorGroupA.add(heroRig.root);
    actorGroupB.add(rivalRig.root);

    // 6b. Pooled Additive Shonen Speed-Clone Afterimage Ghosts (3 per fighter!)
    const GHOST_COUNT = 3;
    const heroGhosts: FighterRigInstance[] = [];
    const rivalGhosts: FighterRigInstance[] = [];
    for (let i = 0; i < GHOST_COUNT; i++) {
      const ghA = buildShonenFighterRig('ghost');
      const ghB = buildShonenFighterRig('ghost');
      ghA.root.rotation.set(0, 0, 0);
      ghB.root.rotation.set(0, Math.PI, 0);
      stagePivot.add(ghA.root, ghB.root);
      heroGhosts.push(ghA);
      rivalGhosts.push(ghB);
    }

    // Ring buffer of trailing fighter states for speed-clone ghosts (zero per-frame alloc!)
    interface GhostSample {
      x: number;
      y: number;
      z: number;
      frame: CombatSolvedFrame | null;
      stance: BurstFighterStance;
      valid: boolean;
    }
    const GHOST_HIST_LEN = 16;
    const ghostHistA: GhostSample[] = Array.from({ length: GHOST_HIST_LEN }, () => ({
      x: 0,
      y: 0,
      z: 0,
      frame: null,
      stance: 'attack',
      valid: false,
    }));
    const ghostHistB: GhostSample[] = Array.from({ length: GHOST_HIST_LEN }, () => ({
      x: 0,
      y: 0,
      z: 0,
      frame: null,
      stance: 'attack',
      valid: false,
    }));
    let ghostHistHead = 0;
    let ghostSampleAccum = 0;
    let shunpoGhostHoldTimer = 0;
    const shunpoAnchorA = new THREE.Vector3();
    const shunpoAnchorB = new THREE.Vector3();

    // 6c. Close-Range Kinetic Velocity Streaks whipping right through the fighters' clash zone!
    const CLOSE_STREAK_COUNT = 22;
    const closeStreakGeo = new THREE.CylinderGeometry(0.008, 0.002, 1.0, 4);
    closeStreakGeo.rotateX(Math.PI / 2);
    disposables.push(closeStreakGeo);
    interface CloseStreakItem {
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicMaterial;
      angle: number;
      radius: number;
      y: number;
      zPos: number;
      speed: number;
      len: number;
      sideFlag: 0 | 1;
    }
    const closeStreaks: CloseStreakItem[] = [];
    for (let i = 0; i < CLOSE_STREAK_COUNT; i++) {
      const sideFlag: 0 | 1 = i % 2 === 0 ? 0 : 1;
      const mat = new THREE.MeshBasicMaterial({
        color: sideFlag === 0 ? 0xf97316 : 0xf43f5e,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      disposables.push(mat);
      const mesh = new THREE.Mesh(closeStreakGeo, mat);
      stagePivot.add(mesh);
      closeStreaks.push({
        mesh,
        mat,
        angle: (i / CLOSE_STREAK_COUNT) * Math.PI * 2,
        radius: 0.95 + (i % 4) * 0.42,
        y: 0.45 + ((i * 0.47) % 1.85),
        zPos: ((i * 0.83) % 5.6) - 2.8,
        speed: 22 + (i % 5) * 6.5,
        len: 0.85 + (i % 3) * 0.55,
        sideFlag,
      });
    }

    // Aura Halos & Volumetric Rising Ki Flame Pillars beneath each fighter
    const auraRingGeo = new THREE.RingGeometry(0.42, 0.72, 32);
    auraRingGeo.rotateX(-Math.PI / 2);
    const auraFlameGeo = new THREE.CylinderGeometry(0.24, 0.68, 2.05, 16, 1, true);
    const auraSpiralGeo = new THREE.TorusGeometry(0.56, 0.022, 6, 28, Math.PI * 1.45);
    const heroAuraMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const rivalAuraMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const heroFlameMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const rivalFlameMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const heroSpiralMat = new THREE.MeshBasicMaterial({
      color: 0xffd18c,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const rivalSpiralMat = new THREE.MeshBasicMaterial({
      color: 0xffa6be,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposables.push(
      auraRingGeo,
      auraFlameGeo,
      auraSpiralGeo,
      heroAuraMat,
      rivalAuraMat,
      heroFlameMat,
      rivalFlameMat,
      heroSpiralMat,
      rivalSpiralMat,
    );
    const heroAuraHalo = new THREE.Mesh(auraRingGeo, heroAuraMat);
    heroAuraHalo.position.y = 0.025;
    const heroFlamePillar = new THREE.Mesh(auraFlameGeo, heroFlameMat);
    heroFlamePillar.position.y = 1.02;
    const heroSpiralA = new THREE.Mesh(auraSpiralGeo, heroSpiralMat);
    heroSpiralA.rotation.x = Math.PI * 0.42;
    heroSpiralA.position.y = 0.62;
    const heroSpiralB = new THREE.Mesh(auraSpiralGeo, heroSpiralMat);
    heroSpiralB.rotation.x = Math.PI * 0.56;
    heroSpiralB.rotation.z = Math.PI;
    heroSpiralB.position.y = 1.24;
    actorGroupA.add(heroAuraHalo, heroFlamePillar, heroSpiralA, heroSpiralB);

    const rivalAuraHalo = new THREE.Mesh(auraRingGeo, rivalAuraMat);
    rivalAuraHalo.position.y = 0.025;
    const rivalFlamePillar = new THREE.Mesh(auraFlameGeo, rivalFlameMat);
    rivalFlamePillar.position.y = 1.02;
    const rivalSpiralA = new THREE.Mesh(auraSpiralGeo, rivalSpiralMat);
    rivalSpiralA.rotation.x = Math.PI * 0.42;
    rivalSpiralA.position.y = 0.62;
    const rivalSpiralB = new THREE.Mesh(auraSpiralGeo, rivalSpiralMat);
    rivalSpiralB.rotation.x = Math.PI * 0.56;
    rivalSpiralB.rotation.z = Math.PI;
    rivalSpiralB.position.y = 1.24;
    actorGroupB.add(rivalAuraHalo, rivalFlamePillar, rivalSpiralA, rivalSpiralB);

    // 6d. Opposing Tug-of-War Clash Energy Sphere & Dual Pressure Cones
    const tugClashGroup = new THREE.Group();
    tugClashGroup.visible = false;
    stagePivot.add(tugClashGroup);
    const tugCoreGeo = new THREE.IcosahedronGeometry(0.18, 2);
    const tugCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const tugShellGeo = new THREE.IcosahedronGeometry(0.32, 1);
    const tugShellMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      wireframe: true,
      depthWrite: false,
    });
    const tugBeamGeo = new THREE.ConeGeometry(0.14, 1.0, 12, 1, true);
    tugBeamGeo.rotateX(Math.PI / 2);
    const tugBeamHeroMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const tugBeamRivalMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    disposables.push(
      tugCoreGeo,
      tugCoreMat,
      tugShellGeo,
      tugShellMat,
      tugBeamGeo,
      tugBeamHeroMat,
      tugBeamRivalMat,
    );
    const tugCoreMesh = new THREE.Mesh(tugCoreGeo, tugCoreMat);
    const tugShellMesh = new THREE.Mesh(tugShellGeo, tugShellMat);
    const tugBeamHero = new THREE.Mesh(tugBeamGeo, tugBeamHeroMat);
    const tugBeamRival = new THREE.Mesh(tugBeamGeo, tugBeamRivalMat);
    tugBeamRival.rotation.y = Math.PI;
    tugClashGroup.add(tugCoreMesh, tugShellMesh, tugBeamHero, tugBeamRival);

    // 7. Central Clash Starburst, Crackling 3D Lightning, Shockwave Rings, Sparks, Debris & Warp Pillars
    const clashBurstGroup = new THREE.Group();
    clashBurstGroup.visible = false;
    scene.add(clashBurstGroup);

    const burstCoreGeo = new THREE.OctahedronGeometry(0.24, 1);
    const burstCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const burstRayGeo = new THREE.BoxGeometry(1.75, 0.06, 0.06);
    const burstRayMatA = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const burstRayMatB = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposables.push(burstCoreGeo, burstCoreMat, burstRayGeo, burstRayMatA, burstRayMatB);

    const burstCoreMesh = new THREE.Mesh(burstCoreGeo, burstCoreMat);
    clashBurstGroup.add(burstCoreMesh);
    for (let i = 0; i < 6; i++) {
      const ray = new THREE.Mesh(burstRayGeo, i % 2 === 0 ? burstRayMatA : burstRayMatB);
      ray.rotation.set((i * Math.PI) / 6, (i * Math.PI) / 3, (i * Math.PI) / 4);
      clashBurstGroup.add(ray);
    }

    // 7b. Pooled 3D Jagged Clash Lightning Bolts (5 bolts, 10 segments each)
    const LIGHTNING_COUNT = 5;
    const LIGHTNING_VERTS = 11;
    interface LightningBoltItem {
      line: THREE.Line;
      positions: Float32Array;
      attr: THREE.BufferAttribute;
      mat: THREE.LineBasicMaterial;
      life: number;
      maxLife: number;
    }
    const lightningBolts: LightningBoltItem[] = [];
    for (let i = 0; i < LIGHTNING_COUNT; i++) {
      const positions = new Float32Array(LIGHTNING_VERTS * 3);
      const geo = new THREE.BufferGeometry();
      const attr = new THREE.BufferAttribute(positions, 3);
      geo.setAttribute('position', attr);
      const mat = new THREE.LineBasicMaterial({
        color: i === 0 ? 0xffffff : 0xffe082,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      disposables.push(geo, mat);
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      line.frustumCulled = false;
      scene.add(line);
      lightningBolts.push({ line, positions, attr, mat, life: 0, maxLife: 0.16 });
    }

    // 7c. Pooled Shattered Rock Debris Chunks (18 bouncing chunks on ground crater slam!)
    interface DebrisChunkItem {
      mesh: THREE.Mesh;
      vel: THREE.Vector3;
      rotVel: THREE.Vector3;
      life: number;
      maxLife: number;
    }
    const debrisGeo = new THREE.DodecahedronGeometry(0.11, 0);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0x262d42,
      roughness: 0.8,
      metalness: 0.2,
      emissive: 0x5c2410,
      emissiveIntensity: 0.45,
    });
    disposables.push(debrisGeo, debrisMat);
    const debrisChunks: DebrisChunkItem[] = [];
    for (let i = 0; i < 18; i++) {
      const mesh = new THREE.Mesh(debrisGeo, debrisMat);
      mesh.visible = false;
      scene.add(mesh);
      debrisChunks.push({
        mesh,
        vel: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
        life: 0,
        maxLife: 1.4,
      });
    }

    // Shockwave Ring Pool (8 rings)
    const shockRingGeo = new THREE.RingGeometry(0.18, 0.3, 36);
    disposables.push(shockRingGeo);
    const shockRings: ShockRingItem[] = [];
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      disposables.push(mat);
      const mesh = new THREE.Mesh(shockRingGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      shockRings.push({ mesh, mat, life: 0, maxLife: 0.36, maxScale: 4.5 });
    }

    // Radial Spark Pool (42 sparks)
    const sparkGeo = new THREE.BoxGeometry(0.028, 0.028, 0.34);
    disposables.push(sparkGeo);
    const sparks: SparkItem[] = [];
    for (let i = 0; i < 42; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffe082,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      disposables.push(mat);
      const mesh = new THREE.Mesh(sparkGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      sparks.push({ mesh, mat, vel: new THREE.Vector3(), life: 0, maxLife: 0.32 });
    }

    // Pooled Flying & Ricocheting Projectiles (16 bolts — arrows & bullet tracers)
    const projArrowGeo = new THREE.CylinderGeometry(0.012, 0.008, 0.88, 6);
    projArrowGeo.rotateX(Math.PI / 2);
    const projBulletGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.56, 6);
    projBulletGeo.rotateX(Math.PI / 2);
    disposables.push(projArrowGeo, projBulletGeo);

    const projectiles: ProjectileItem[] = [];
    for (let i = 0; i < 16; i++) {
      const isArrow = i < 8;
      const mat = new THREE.MeshBasicMaterial({
        color: isArrow ? 0x38bdf8 : 0xfbbf24,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      disposables.push(mat);
      const mesh = new THREE.Mesh(isArrow ? projArrowGeo : projBulletGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      projectiles.push({
        mesh,
        mat,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.28,
        isArrow,
      });
    }

    // Shunpo / Hirenkyaku Vanish Warp Pillars (4 pooled pillars)
    const pillarGeo = new THREE.CylinderGeometry(0.32, 0.38, 2.35, 16, 1, true);
    disposables.push(pillarGeo);
    const warpPillars: WarpPillarItem[] = [];
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      disposables.push(mat);
      const mesh = new THREE.Mesh(pillarGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      warpPillars.push({ mesh, mat, life: 0, maxLife: 0.28 });
    }

    // Scratch vectors (zero per-frame allocations!)
    const tmpA = new THREE.Vector3();
    const tmpB = new THREE.Vector3();
    const tmpMid = new THREE.Vector3();
    const tmpDir = new THREE.Vector3();
    const tmpCamDesired = new THREE.Vector3();
    const tmpTargetDesired = new THREE.Vector3();
    const tmpWorldA = new THREE.Vector3();
    const tmpWorldB = new THREE.Vector3();
    const tmpLookQuat = new THREE.Quaternion();
    const zAxis = new THREE.Vector3(0, 0, 1);

    // VFX Spawner Helpers
    let burstFlashTimer = 0;
    let cameraShakeIntensity = 0;
    let nextSparkIdx = 0;
    let nextRingIdx = 0;
    let nextPillarIdx = 0;

    const spawnShockRing = (
      pos: THREE.Vector3,
      colorHex: number,
      maxScale: number,
      facePos: THREE.Vector3 | null,
      flatFloor = false,
    ) => {
      const r = shockRings[nextRingIdx % shockRings.length];
      nextRingIdx++;
      r.mesh.position.copy(pos);
      if (flatFloor) {
        r.mesh.rotation.set(-Math.PI / 2, 0, 0);
      } else if (facePos) {
        r.mesh.lookAt(facePos);
      } else {
        r.mesh.lookAt(camera.position);
      }
      r.mat.color.setHex(colorHex);
      r.mat.opacity = 0.95;
      r.mesh.scale.setScalar(0.35);
      r.mesh.visible = true;
      r.life = 0.34;
      r.maxLife = 0.34;
      r.maxScale = maxScale;
    };

    const spawnSparks = (pos: THREE.Vector3, count: number, colorA: number, colorB: number, speed = 8.5) => {
      for (let i = 0; i < count; i++) {
        const sp = sparks[nextSparkIdx % sparks.length];
        nextSparkIdx++;
        sp.mesh.position.copy(pos);
        const theta = Math.random() * Math.PI * 2;
        const phi = (Math.random() - 0.35) * Math.PI;
        const spd = speed * (0.55 + Math.random() * 0.85);
        sp.vel.set(
          Math.cos(theta) * Math.cos(phi) * spd,
          Math.sin(phi) * spd + 1.4,
          Math.sin(theta) * Math.cos(phi) * spd,
        );
        sp.mat.color.setHex(i % 3 === 0 ? 0xffffff : i % 2 === 0 ? colorA : colorB);
        sp.mat.opacity = 1.0;
        sp.mesh.visible = true;
        sp.life = 0.22 + Math.random() * 0.16;
        sp.maxLife = sp.life;
      }
    };

    const spawnWarpPillar = (worldPos: THREE.Vector3, colorHex: number) => {
      const p = warpPillars[nextPillarIdx % warpPillars.length];
      nextPillarIdx++;
      p.mesh.position.set(worldPos.x, worldPos.y + 1.12, worldPos.z);
      p.mesh.scale.set(1.1, 1.0, 1.1);
      p.mat.color.setHex(colorHex);
      p.mat.opacity = 0.72;
      p.mesh.visible = true;
      p.life = 0.26;
      p.maxLife = 0.26;
    };

    const spawnProjectileVolley = (
      from: THREE.Vector3,
      to: THREE.Vector3,
      isArrow: boolean,
      colorHex: number,
      count: number,
      ricochetMode: boolean,
    ) => {
      const baseStart = isArrow ? 0 : 8;
      for (let k = 0; k < count; k++) {
        const slot = baseStart + ((Math.floor(Math.random() * 8) + k) % 8);
        const pr = projectiles[slot];
        pr.pos.copy(from);
        if (ricochetMode) {
          // Deflected arrow/bullet spinning wildly upward & outward off a blade/ki guard!
          const sideSign = k % 2 === 0 ? 1 : -1;
          tmpDir
            .subVectors(to, from)
            .normalize()
            .set(
              sideSign * (0.65 + Math.random() * 0.5),
              0.55 + Math.random() * 0.65,
              (Math.random() - 0.5) * 0.7,
            )
            .normalize();
          pr.vel.copy(tmpDir).multiplyScalar(14 + Math.random() * 6);
          pr.life = 0.28;
          pr.maxLife = 0.28;
        } else {
          tmpDir.subVectors(to, from);
          const dist = Math.max(0.5, tmpDir.length());
          tmpDir.normalize();
          tmpDir.x += (Math.random() - 0.5) * 0.14;
          tmpDir.y += (Math.random() - 0.5) * 0.12;
          tmpDir.normalize();
          const speed = Math.max(10, dist * 4.4);
          pr.vel.copy(tmpDir).multiplyScalar(speed);
          pr.life = Math.min(0.32, dist / speed);
          pr.maxLife = Math.max(0.12, pr.life);
        }
        pr.mesh.position.copy(pr.pos);
        tmpLookQuat.setFromUnitVectors(zAxis, tmpDir.clone().normalize());
        pr.mesh.quaternion.copy(tmpLookQuat);
        pr.mat.color.setHex(colorHex);
        pr.mat.opacity = 1.0;
        pr.mesh.visible = true;
      }
    };

    const baseBgColor = new THREE.Color(0x070812);
    const targetBgColor = new THREE.Color(0x070812);
    const tintColorScratch = new THREE.Color();

    let nextLightningIdx = 0;
    const spawnLightningArc = (
      from: THREE.Vector3,
      to: THREE.Vector3,
      colorHex: number,
      jitter = 0.28,
      duration = 0.16,
    ) => {
      const lb = lightningBolts[nextLightningIdx % lightningBolts.length];
      nextLightningIdx++;
      const posArr = lb.positions;
      for (let s = 0; s < LIGHTNING_VERTS; s++) {
        const t = s / (LIGHTNING_VERTS - 1);
        const env = Math.sin(t * Math.PI);
        const jx = (Math.random() - 0.5) * 2 * jitter * env;
        const jy = (Math.random() - 0.5) * 2 * jitter * env;
        const jz = (Math.random() - 0.5) * 2 * jitter * env;
        posArr[s * 3] = lerp(from.x, to.x, t) + jx;
        posArr[s * 3 + 1] = lerp(from.y, to.y, t) + jy;
        posArr[s * 3 + 2] = lerp(from.z, to.z, t) + jz;
      }
      lb.attr.needsUpdate = true;
      lb.mat.color.setHex(colorHex);
      lb.mat.opacity = 1.0;
      lb.line.visible = true;
      lb.life = duration;
      lb.maxLife = duration;
    };

    const spawnGroundCraterAndDebris = (worldPos: THREE.Vector3, accentColorHex: number, heavy: boolean) => {
      craterGroup.position.set(worldPos.x, 0, worldPos.z);
      craterGroup.rotation.y = Math.random() * Math.PI * 2;
      craterGroup.scale.setScalar(heavy ? 1.28 : 0.96);
      craterRingMat.color.setHex(accentColorHex);
      craterGroup.visible = true;
      debrisMat.emissive.setHex(accentColorHex);

      const count = heavy ? 18 : 12;
      for (let i = 0; i < count; i++) {
        const dc = debrisChunks[i];
        const a = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const spd = (heavy ? 5.2 : 3.6) + Math.random() * 4.2;
        dc.mesh.position.set(
          worldPos.x + Math.cos(a) * (0.15 + Math.random() * 0.35),
          0.14 + Math.random() * 0.15,
          worldPos.z + Math.sin(a) * (0.15 + Math.random() * 0.35),
        );
        const sc = 0.55 + Math.random() * (heavy ? 1.1 : 0.75);
        dc.mesh.scale.set(sc * 1.2, sc * 0.75, sc);
        dc.vel.set(Math.cos(a) * spd, (heavy ? 5.6 : 3.9) + Math.random() * 3.4, Math.sin(a) * spd);
        dc.rotVel.set(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
        );
        dc.life = 1.35 + Math.random() * 0.45;
        dc.maxLife = dc.life;
        dc.mesh.visible = true;
      }
    };

    const triggerClashBurst = (
      worldPos: THREE.Vector3,
      clashType: BurstClashType,
      colorA: number,
      colorB: number,
      heavy = false,
      goldPerfect = false,
    ) => {
      clashBurstGroup.position.copy(worldPos);
      clashBurstGroup.visible = true;
      clashBurstGroup.scale.setScalar(heavy ? 1.65 : goldPerfect ? 1.35 : 1.08);
      burstRayMatA.color.setHex(goldPerfect ? 0xfacc15 : colorA);
      burstRayMatB.color.setHex(goldPerfect ? 0xffffff : colorB);
      burstFlashTimer = heavy ? 0.36 : goldPerfect ? 0.28 : 0.22;
      clashCoreLight.position.copy(worldPos);
      clashCoreLight.color.setHex(goldPerfect ? 0xfacc15 : heavy ? 0xffffff : colorA);
      clashCoreLight.intensity = heavy ? 16 : goldPerfect ? 13 : 9.5;
      cameraShakeIntensity = Math.max(cameraShakeIntensity, heavy ? 0.34 : goldPerfect ? 0.24 : 0.16);

      spawnShockRing(worldPos, goldPerfect ? 0xfacc15 : colorA, heavy ? 5.4 : goldPerfect ? 4.3 : 3.2, camera.position, false);
      spawnShockRing(worldPos, goldPerfect ? 0xffffff : colorB, heavy ? 4.4 : 2.5, null, true);
      spawnSparks(worldPos, heavy ? 24 : goldPerfect ? 20 : 14, goldPerfect ? 0xfacc15 : colorA, colorB, heavy ? 12.0 : 9.0);

      // Snap crackling 3D lightning bolts radiating from the clash point!
      const boltCount = heavy ? 4 : goldPerfect ? 3 : 2;
      for (let b = 0; b < boltCount; b++) {
        const ang = Math.random() * Math.PI * 2;
        const reach = heavy ? 2.1 : goldPerfect ? 1.7 : 1.25;
        tmpDir.set(
          worldPos.x + Math.cos(ang) * reach,
          worldPos.y + (Math.random() - 0.3) * 1.4,
          worldPos.z + Math.sin(ang) * reach,
        );
        spawnLightningArc(
          worldPos,
          tmpDir,
          b === 0 ? 0xffffff : goldPerfect ? 0xfacc15 : b % 2 === 0 ? colorA : colorB,
          heavy ? 0.42 : 0.26,
          heavy ? 0.22 : 0.14,
        );
      }

      if (heavy) {
        combatAudioEngine.playBurstFinisher();
      } else if (goldPerfect) {
        combatAudioEngine.playPerfectClashSurge();
      } else {
        combatAudioEngine.playClashDeflect(clashType);
      }
    };

    // 8. Burst Zone Choreography State Machine
    let phase: BurstZonePhase = 'intro_clash';
    let phaseElapsed = 0;
    let roundIndex = 0;
    let roundElapsed = 0;
    let roundClashFired = false;
    let roundSecondClashFired = false;
    let roundBeat1PerfectClaimed = false;
    let roundBeat2PerfectClaimed = false;
    let roundProjFired = false;
    let roundEntryFlashDone = false;
    let introClashFired = false;
    let finisherRepulseFired = false;
    let finisherImpactFired = false;
    let finisherGroundSlamFired = false;
    let finisherSlowMoTimer = 0;
    let tugGauge = 0; // -100..+100
    let mashCount = 0;
    let clashHitCount = 0;
    let perfectClashCount = 0;
    let inPerfectWindow = false;
    let lastPerfectNonce = 0;
    let lastPerfectLabel = '';
    let impactFlashNonce = 0;
    let impactFlashTone: BurstImpactFlashTone = 'hero';
    let peakCps = 0;
    let grade: BurstRankGrade = 'A';
    let vortexIntensityHud = 0.4;
    let mashTimestamps: number[] = [];
    let ambientLightningCooldown = 0;
    let currentDutchRollRad = 0;
    let winner: 'hero' | 'rival' | null = null;
    let showcaseCycleIndex = 0;
    let elapsedTotal = 0;
    let hudEmitTimer = 0;
    let currentOrbitRad = 0;
    let currentCamFov = 44;
    let camWhipBoost = 0;
    let currentOffA = new THREE.Vector3(0, 0, -0.7);
    let currentOffB = new THREE.Vector3(0, 0, 0.7);

    /**
     * DBZ Budokai Readable Hyperspace Speed Curve:
     * Maps normalized round progress (0..1) into a blistering two-beat strike-deflect flurry:
     *  - 0.00..0.24: Hyper-snap 2.5x dash-in straight into clashAtNorm
     *  - 0.24..0.37: Crisp readable impact hitstop hold (so eyes read the clash silhouette!)
     *  - 0.37..0.67: 2.8x blur-speed follow-through & rapid counter-strike re-engagement
     *  - 0.67..0.79: Second crisp clash-deflect hitstop beat!
     *  - 0.79..1.00: Explosive follow-through launching into next round
     */
    const evalHyperspaceClipNorm = (rNorm: number, clashAt: number): { clipNorm: number; inHitstop: boolean; flurryIntensity: number } => {
      const c = clamp(clashAt, 0.28, 0.68);
      if (rNorm < 0.24) {
        const u = smoothstep(0, 0.24, rNorm);
        return { clipNorm: lerp(0.05, c, u), inHitstop: false, flurryIntensity: 1.0 };
      }
      if (rNorm < 0.37) {
        // Readable micro-hitstop right at clash contact!
        const u = (rNorm - 0.24) / 0.13;
        return { clipNorm: lerp(c, Math.min(0.95, c + 0.045), u), inHitstop: true, flurryIntensity: 0.25 };
      }
      if (rNorm < 0.67) {
        // Blistering blur-speed follow-through + instant snap into counter-beat!
        const u = (rNorm - 0.37) / 0.3;
        if (u < 0.42) {
          return { clipNorm: lerp(c + 0.045, 0.96, u / 0.42), inHitstop: false, flurryIntensity: 1.35 };
        }
        const u2 = (u - 0.42) / 0.58;
        return { clipNorm: lerp(0.12, c, smoothstep(0, 1, u2)), inHitstop: false, flurryIntensity: 1.45 };
      }
      if (rNorm < 0.79) {
        // Second crisp readable clash lock!
        const u = (rNorm - 0.67) / 0.12;
        return { clipNorm: lerp(c, Math.min(0.96, c + 0.05), u), inHitstop: true, flurryIntensity: 0.3 };
      }
      // Explosive exit whip into next round
      const u = (rNorm - 0.79) / 0.21;
      return { clipNorm: lerp(Math.min(0.96, c + 0.05), 1.0, u), inHitstop: false, flurryIntensity: 1.25 };
    };

    const resolveTrack = (clipId: string, wClass: RandomizerWeaponClass): CombatSolvedTrack => {
      const { solvedTrackMap: map, allClips: clips } = propsRef.current;
      const direct = map.get(clipId);
      if (direct) return direct;
      const fallbackClip = resolveMatchupClip(clips, clipId, wClass);
      return map.get(fallbackClip.id) ?? map.values().next().value!;
    };

    const syncAllWeapons = (wA: RandomizerWeaponClass, wB: RandomizerWeaponClass, isMirrored: boolean) => {
      equipFighterWeapon(heroRig, wA, isMirrored);
      equipFighterWeapon(rivalRig, wB, isMirrored);
      for (let i = 0; i < GHOST_COUNT; i++) {
        equipFighterWeapon(heroGhosts[i], wA, isMirrored);
        equipFighterWeapon(rivalGhosts[i], wB, isMirrored);
      }
    };

    const clearGhosts = () => {
      for (let i = 0; i < GHOST_HIST_LEN; i++) {
        ghostHistA[i].valid = false;
        ghostHistB[i].valid = false;
      }
      shunpoGhostHoldTimer = 0;
      for (let i = 0; i < GHOST_COUNT; i++) {
        heroGhosts[i].setGhostAppearance(0xffffff, 0);
        rivalGhosts[i].setGhostAppearance(0xffffff, 0);
      }
    };

    const computePerformanceGrade = (isHeroWin: boolean): BurstRankGrade => {
      if (propsRef.current.playMode === 'showcase') return 'S';
      if (!isHeroWin) return perfectClashCount >= 2 ? 'B' : 'C';
      const score = mashCount * 1.4 + perfectClashCount * 16 + peakCps * 4 + Math.max(0, tugGauge) * 0.4;
      if (score >= 110 || (perfectClashCount >= 3 && peakCps >= 6)) return 'S+';
      if (score >= 82 || perfectClashCount >= 2) return 'S';
      if (score >= 55) return 'A';
      return 'B';
    };

    const fireImpactFlash = (tone: BurstImpactFlashTone) => {
      impactFlashNonce++;
      impactFlashTone = tone;
    };

    const emitHudNow = () => {
      const m = propsRef.current.matchup;
      const curRound = m.rounds[clamp(roundIndex, 0, m.rounds.length - 1)];
      const finSpec = winner === 'rival' ? m.finisherB : m.finisherA;
      const duelProgress =
        phase === 'intro_clash'
          ? 0
          : phase === 'clash_duel'
            ? clamp((roundIndex + clamp(roundElapsed / 0.95, 0, 1)) / m.rounds.length, 0, 1)
            : 1;
      propsRef.current.onStateUpdate({
        phase,
        roundIndex,
        totalRounds: m.rounds.length,
        roundLabel:
          phase === 'intro_clash'
            ? 'BURST ZONE INITIATED'
            : phase === 'finisher' || phase === 'ko_aura'
              ? finSpec.title
              : curRound.label,
        clashType: phase === 'intro_clash' ? m.introClashType : curRound.clashType,
        tugGauge: clamp(tugGauge, -100, 100),
        duelProgress,
        mashCount,
        clashHitCount,
        perfectClashCount,
        inPerfectWindow,
        lastPerfectNonce,
        lastPerfectLabel,
        impactFlashNonce,
        impactFlashTone,
        peakCps: Math.round(peakCps * 10) / 10,
        grade,
        inSlowMo: finisherSlowMoTimer > 0,
        vortexIntensity: clamp(vortexIntensityHud, 0, 1),
        winner,
        finisherTitle: finSpec.title,
        finisherTagline: finSpec.tagline,
      });
    };

    const resetDuel = (incrementShowcaseCycle = false) => {
      const m = propsRef.current.matchup;
      if (incrementShowcaseCycle) showcaseCycleIndex++;
      phase = 'intro_clash';
      phaseElapsed = 0;
      roundIndex = 0;
      roundElapsed = 0;
      roundClashFired = false;
      roundSecondClashFired = false;
      roundBeat1PerfectClaimed = false;
      roundBeat2PerfectClaimed = false;
      roundProjFired = false;
      roundEntryFlashDone = false;
      introClashFired = false;
      finisherRepulseFired = false;
      finisherImpactFired = false;
      finisherGroundSlamFired = false;
      finisherSlowMoTimer = 0;
      tugGauge = 0;
      mashCount = 0;
      clashHitCount = 0;
      perfectClashCount = 0;
      inPerfectWindow = false;
      peakCps = 0;
      grade = 'A';
      mashTimestamps = [];
      winner = null;
      pendingMashesRef.current = 0;
      currentOrbitRad = 0;
      camWhipBoost = 0;
      currentDutchRollRad = 0;
      currentOffA.set(0, 0, -m.engagementDistM * 0.5);
      currentOffB.set(0, 0, m.engagementDistM * 0.5);
      craterGroup.visible = false;
      tugClashGroup.visible = false;
      for (let i = 0; i < debrisChunks.length; i++) {
        debrisChunks[i].life = 0;
        debrisChunks[i].mesh.visible = false;
      }
      for (let i = 0; i < lightningBolts.length; i++) {
        lightningBolts[i].life = 0;
        lightningBolts[i].line.visible = false;
      }

      // Update hyperspace colors immediately to match this matchup
      heroRimLight.color.setHex(m.colorAHex);
      rivalRimLight.color.setHex(m.colorBHex);
      heroAuraMat.color.setHex(m.colorAHex);
      rivalAuraMat.color.setHex(m.colorBHex);
      heroFlameMat.color.setHex(m.colorAHex);
      rivalFlameMat.color.setHex(m.colorBHex);
      tugBeamHeroMat.color.setHex(m.colorAHex);
      tugBeamRivalMat.color.setHex(m.colorBHex);
      arenaRingMats.forEach((rm, idx) => {
        rm.color.setHex(idx % 2 === 0 ? m.colorAHex : m.colorBHex);
      });
      speedLines.forEach((sl) => {
        sl.mat.color.setHex(sl.sideFlag === 0 ? m.colorAHex : m.colorBHex);
      });
      closeStreaks.forEach((cs) => {
        cs.mat.color.setHex(cs.sideFlag === 0 ? m.colorAHex : m.colorBHex);
      });

      heroRig.resetTrail();
      rivalRig.resetTrail();
      clearGhosts();
      emitHudNow();
    };

    // Initial weapon sync & reset
    syncAllWeapons(propsRef.current.matchup.weaponA, propsRef.current.matchup.weaponB, propsRef.current.mirror);
    weaponSyncDirtyRef.current = false;
    resetDuel(false);
    restartRequestedRef.current = false;

    // ResizeObserver & WebGL Context Safety
    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let contextLost = false;
    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
    };
    const onContextRestored = () => {
      contextLost = false;
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);

    // Helper to apply weapon FX + tactical Burst Zone stances (Quincy Bow-Shield Parry & Gun-Kata Weave!)
    const updateFighterWeaponFX = (
      rig: FighterRigInstance,
      weapon: RandomizerWeaponClass,
      stance: BurstFighterStance,
      targetWorld: THREE.Vector3,
      normT: number,
      impactPulse: number,
      isAttacking: boolean,
      isHeavy: boolean,
      sideSign: 1 | -1,
      timeSec: number,
    ) => {
      if (weapon === 'bow') {
        if (stance === 'bowShieldParry' || stance === 'bowMeleeBash') {
          const isBashActive = stance === 'bowMeleeBash' && normT >= 0.38 && normT <= 0.72;
          const parryTilt = Math.sin(timeSec * 4.5 + sideSign) * 0.4;
          rig.applyBowShieldParryPose(1.0, impactPulse, parryTilt, isBashActive, timeSec);
        } else {
          const drawTension = isAttacking
            ? clamp(Math.sin(clamp(normT, 0, 0.72) * (Math.PI / 0.72)), 0.15, 1.0)
            : 0.2;
          const releaseFlash = isAttacking && normT >= 0.42 && normT <= 0.56;
          rig.applyProceduralAimTarget([targetWorld.x, targetWorld.y, targetWorld.z], 0.72, 'bow');
          const origin = rig.getBowReleaseOriginWorld();
          const aimDir: [number, number, number] | null = origin
            ? [targetWorld.x - origin[0], targetWorld.y - origin[1], targetWorld.z - origin[2]]
            : null;
          rig.updateBowChargeState(drawTension, isHeavy, releaseFlash, aimDir, timeSec);
        }
      } else if (weapon === 'pistols') {
        const pulseA =
          isAttacking && (Math.abs(normT - 0.34) < 0.08 || Math.abs(normT - 0.54) < 0.08)
            ? 1.0
            : 0.0;
        const pulseB =
          isAttacking && (Math.abs(normT - 0.42) < 0.08 || Math.abs(normT - 0.62) < 0.08)
            ? 1.0
            : 0.0;
        if (stance === 'gunKataWeave') {
          rig.applyGunKataWeavePose(
            timeSec * 8.2 + (sideSign < 0 ? 1.7 : 0),
            1.0,
            pulseA > 0.1 || pulseB > 0.1 || isAttacking,
          );
        }
        rig.applyProceduralAimTarget([targetWorld.x, targetWorld.y, targetWorld.z], 0.72, 'pistols');
        rig.updateDualPistolsState(
          pulseA,
          pulseB,
          [targetWorld.x, targetWorld.y, targetWorld.z],
          0.78,
          isHeavy,
          timeSec,
        );
      }
    };

    // 9. Main 60fps RAF Animation Loop
    let rafId = 0;
    let lastTimeMs = performance.now();

    const animate = (nowMs: number) => {
      rafId = requestAnimationFrame(animate);
      if (contextLost) return;

      const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - lastTimeMs) / 1000));
      lastTimeMs = nowMs;

      const {
        matchup: m,
        playMode: mode,
        qteDifficulty: diff,
        cameraStyle: camStyle,
        showcaseWinnerMode: showcaseWinPref,
        isPlaying: playing,
        playbackSpeed: spd,
        mirror: isMirrored,
        autoOrbit: orbitEnabled,
      } = propsRef.current;

      if (weaponSyncDirtyRef.current) {
        syncAllWeapons(m.weaponA, m.weaponB, isMirrored);
        weaponSyncDirtyRef.current = false;
      }

      if (restartRequestedRef.current) {
        restartRequestedRef.current = false;
        resetDuel(false);
      }

      // Finisher decisive slow-mo time dilation (0.18x during shatter moment!)
      if (finisherSlowMoTimer > 0 && playing) {
        finisherSlowMoTimer = Math.max(0, finisherSlowMoTimer - rawDt);
      }
      const slowMoScale = finisherSlowMoTimer > 0 ? 0.18 : 1.0;
      const dt = playing ? rawDt * clamp(spd, 0.25, 1.5) * slowMoScale : 0;
      elapsedTotal += dt;
      if (!userDraggingCamera && manualOrbitHoldSec > 0) {
        manualOrbitHoldSec = Math.max(0, manualOrbitHoldSec - rawDt);
      }
      if (shunpoGhostHoldTimer > 0) {
        shunpoGhostHoldTimer = Math.max(0, shunpoGhostHoldTimer - rawDt);
      }
      if (camWhipBoost > 0) {
        camWhipBoost = Math.max(0, camWhipBoost - rawDt * 2.8);
      }

      // Process player QTE mashes during clash_duel (with Perfect Clash timing surge!)
      if (pendingMashesRef.current > 0) {
        const count = pendingMashesRef.current;
        pendingMashesRef.current = 0;
        if (phase === 'clash_duel' && mode === 'qte') {
          mashCount += count;
          clashHitCount += count;
          const nowSec = nowMs / 1000;
          for (let k = 0; k < count; k++) mashTimestamps.push(nowSec);
          while (mashTimestamps.length > 0 && nowSec - mashTimestamps[0] > 1.0) {
            mashTimestamps.shift();
          }
          peakCps = Math.max(peakCps, mashTimestamps.length);

          const curR = m.rounds[clamp(roundIndex, 0, m.rounds.length - 1)];
          const rDurNow = 1.06 / clamp(curR.speedMult, 1.0, 1.65);
          const rNormNow = clamp(roundElapsed / rDurNow, 0, 1);
          const inBeat1Win = rNormNow >= 0.21 && rNormNow <= 0.41 && !roundBeat1PerfectClaimed;
          const inBeat2Win = rNormNow >= 0.63 && rNormNow <= 0.83 && !roundBeat2PerfectClaimed;
          const triggeredPerfect = inBeat1Win || inBeat2Win;

          if (triggeredPerfect) {
            if (inBeat1Win) roundBeat1PerfectClaimed = true;
            else roundBeat2PerfectClaimed = true;
            perfectClashCount++;
            tugGauge = clamp(tugGauge + 22, -100, 100);
            lastPerfectNonce++;
            lastPerfectLabel =
              perfectClashCount >= 3
                ? `OVERDRIVE COUNTER ×${perfectClashCount}! +22`
                : 'PERFECT CLASH! +22';
            fireImpactFlash('gold');
            camWhipBoost = Math.max(camWhipBoost, 0.72);
          } else {
            const mashPower = diff === 'casual' ? 13.5 : diff === 'zhard' ? 9.8 : 11.5;
            tugGauge = clamp(tugGauge + count * mashPower, -100, 100);
          }

          // Instant visual/audio clash feedback on every button mash!
          actorGroupA.getWorldPosition(tmpWorldA);
          actorGroupB.getWorldPosition(tmpWorldB);
          tmpMid.addVectors(tmpWorldA, tmpWorldB).multiplyScalar(0.5);
          tmpMid.y += m.clashHeightM;
          triggerClashBurst(tmpMid, curR.clashType, m.colorAHex, m.colorBHex, false, triggeredPerfect);
          emitHudNow();
        }
      }

      // Advance State Machine & Evaluate Fighter Poses
      let heroFrameNorm = 0;
      let rivalFrameNorm = 0;
      let heroTrack = resolveTrack(m.introClipIds[0], m.weaponA);
      let rivalTrack = resolveTrack(m.introClipIds[1], m.weaponB);
      let heroStance: BurstFighterStance = 'attack';
      let rivalStance: BurstFighterStance = 'attack';
      let heroImpactPulse = 0;
      let rivalImpactPulse = 0;
      let heroContactWindow = false;
      let rivalContactWindow = false;
      let heroHeavyFX = false;
      let rivalHeavyFX = false;
      let targetOrbitRad = currentOrbitRad;
      let targetOffAX = 0;
      let targetOffAY = 0;
      let targetOffAZ = -m.engagementDistM * 0.5;
      let targetOffBX = 0;
      let targetOffBY = 0;
      let targetOffBZ = m.engagementDistM * 0.5;
      let vortexSpeedMult = 1.0;
      let desiredFov = 43;
      let ghostIntensity = 0;
      let instantSnapPositions = false;
      let loserDefeatMode: {
        side: 'hero' | 'rival';
        reaction: 'knockbackSpin' | 'skyLaunchDrop' | 'shatterKneel';
        progress: number;
      } | null = null;

      if (phase === 'intro_clash') {
        const INTRO_DUR = 0.68;
        phaseElapsed += dt;
        const p = clamp(phaseElapsed / INTRO_DUR, 0, 1);

        heroStance = m.introStanceA ?? 'attack';
        rivalStance = m.introStanceB ?? 'attack';

        // Blistering dash-in (0..0.28), razor-sharp hitstop freeze (0.28..0.68), then burst!
        const impactAnimNorm = p < 0.28 ? (p / 0.28) * 0.48 : p < 0.68 ? 0.48 : 0.48 + ((p - 0.68) / 0.32) * 0.16;
        heroFrameNorm = impactAnimNorm;
        rivalFrameNorm = impactAnimNorm;
        heroContactWindow = p >= 0.26;
        rivalContactWindow = p >= 0.26;
        heroImpactPulse = p >= 0.26 ? clamp(1 - (p - 0.26) * 1.6, 0.3, 1) : 0.2;
        rivalImpactPulse = heroImpactPulse;
        heroHeavyFX = true;
        rivalHeavyFX = true;
        vortexSpeedMult = p >= 0.28 && p <= 0.66 ? 0.12 : 3.2;
        desiredFov = p < 0.28 ? 50 : p < 0.66 ? 37 : 48;
        ghostIntensity = p < 0.28 ? 0.72 : p > 0.68 ? 0.55 : 0.15;

        // Lunge sharply inward from start into clash collision (defensive Bow-Shield holds its ground!)
        const lungeIn = smoothstep(0, 0.28, p);
        targetOffAZ =
          heroStance === 'bowShieldParry'
            ? -m.engagementDistM * 0.5
            : lerp(-m.engagementDistM * 0.85, -m.engagementDistM * 0.46, lungeIn);
        targetOffBZ =
          rivalStance === 'bowShieldParry'
            ? m.engagementDistM * 0.5
            : lerp(m.engagementDistM * 0.85, m.engagementDistM * 0.46, lungeIn);
        targetOrbitRad = 0;

        if (!introClashFired && p >= 0.28) {
          introClashFired = true;
          clashHitCount++;
          tmpMid.set(0, m.clashHeightM, 0);
          triggerClashBurst(tmpMid, m.introClashType, m.colorAHex, m.colorBHex, false);
          fireImpactFlash('hero');
          combatAudioEngine.playBurstZoneEnter();
          emitHudNow();
        }

        if (phaseElapsed >= INTRO_DUR) {
          phase = 'clash_duel';
          phaseElapsed = 0;
          roundIndex = 0;
          roundElapsed = 0;
          roundClashFired = false;
          roundSecondClashFired = false;
          roundBeat1PerfectClaimed = false;
          roundBeat2PerfectClaimed = false;
          roundProjFired = false;
          roundEntryFlashDone = false;
          emitHudNow();
        }
      } else if (phase === 'clash_duel') {
        const round = m.rounds[clamp(roundIndex, 0, m.rounds.length - 1)];
        // Snappy, blistering DBZ Budokai round cadence (~0.68s..0.96s) with 2 crisp clash beats per round!
        const ROUND_DUR = 1.06 / clamp(round.speedMult, 1.0, 1.65);
        roundElapsed += dt;
        phaseElapsed += dt;

        heroTrack = resolveTrack(round.clipAId, m.weaponA);
        rivalTrack = resolveTrack(round.clipBId, m.weaponB);
        heroStance = round.stanceA ?? 'attack';
        rivalStance = round.stanceB ?? 'attack';

        const rNorm = clamp(roundElapsed / ROUND_DUR, 0, 1);
        const speedSample = evalHyperspaceClipNorm(rNorm, round.clashAtNorm);
        heroFrameNorm = speedSample.clipNorm;
        rivalFrameNorm = speedSample.clipNorm;

        // Perfect Clash counter window indicator for QTE mode
        inPerfectWindow =
          mode === 'qte' &&
          ((rNorm >= 0.21 && rNorm <= 0.41 && !roundBeat1PerfectClaimed) ||
            (rNorm >= 0.63 && rNorm <= 0.83 && !roundBeat2PerfectClaimed));

        // Punchy FOV kick: wide 53 deg during blur-flurry dashes, tight 37 deg punch-in on readable hitstop!
        desiredFov = speedSample.inHitstop ? 37.5 : lerp(47, 53.5, clamp(speedSample.flurryIntensity - 0.4, 0, 1));
        vortexSpeedMult = speedSample.inHitstop ? 0.65 : 3.4 + speedSample.flurryIntensity * 1.4 + Math.abs(tugGauge) * 0.018;
        ghostIntensity = speedSample.inHitstop ? 0.28 : clamp(0.68 * speedSample.flurryIntensity, 0.45, 1.0);

        const beat1Prox = clamp(1 - Math.abs(rNorm - 0.26) / 0.14, 0, 1);
        const beat2Prox = clamp(1 - Math.abs(rNorm - 0.68) / 0.14, 0, 1);
        heroImpactPulse = Math.max(beat1Prox, beat2Prox);
        rivalImpactPulse = heroImpactPulse;
        heroContactWindow = speedSample.inHitstop;
        rivalContactWindow = speedSample.inHitstop;
        heroHeavyFX = roundIndex >= 1 || rNorm >= 0.64;
        rivalHeavyFX = heroHeavyFX;

        // Tug-of-war progression
        if (dt > 0) {
          if (mode === 'showcase') {
            const totalDuelNorm = clamp((roundIndex + rNorm) / m.rounds.length, 0, 1);
            const dramaticWave =
              Math.sin(totalDuelNorm * Math.PI * 3.5) * 34 +
              Math.sin(totalDuelNorm * Math.PI * 8.0) * 10;
            const heroBias =
              showcaseWinPref === 'hero'
                ? 1
                : showcaseWinPref === 'rival'
                  ? -1
                  : showcaseCycleIndex % 2 === 0
                    ? 1
                    : -1;
            const endgamePush = smoothstep(0.68, 1.0, totalDuelNorm) * 78 * heroBias;
            tugGauge = clamp(dramaticWave * (1 - smoothstep(0.75, 1.0, totalDuelNorm)) + endgamePush, -98, 98);
          } else {
            const baseRival = diff === 'casual' ? 18 : diff === 'zhard' ? 36 : 26;
            const rivalSurge = baseRival + Math.sin(elapsedTotal * 5.2) * 8 + roundIndex * (diff === 'zhard' ? 4.2 : 2.5);
            tugGauge = clamp(tugGauge - rivalSurge * dt, -100, 100);
          }
        }

        // Physical tug-of-war push along the clash axis (+Z means Hero pushing Rival back!)
        const pushZ = (tugGauge / 100) * 0.44;
        // Micro-Shunpo angle flick on beat 2 makes the second strike come from a fresh lightning angle!
        const beat2OrbitSnapDeg = rNorm >= 0.56 ? (roundIndex % 2 === 0 ? 22 : -22) : 0;
        const beat2StepX = rNorm >= 0.56 ? (roundIndex % 2 === 0 ? 0.24 : -0.24) : 0;

        targetOffAX = round.offsetA[0] + beat2StepX;
        targetOffAY = round.offsetA[1];
        targetOffAZ = round.offsetA[2] + pushZ;
        targetOffBX = round.offsetB[0] - beat2StepX;
        targetOffBY = round.offsetB[1];
        targetOffBZ = round.offsetB[2] + pushZ;

        // Tactical Stance Stage Motion:
        const postClashT = smoothstep(0.26, 0.56, rNorm);
        if (heroStance === 'bowMeleeBash') {
          targetOffAZ += Math.sin(clamp(rNorm / 0.26, 0, 1) * Math.PI) * 0.16;
          targetOffBZ += postClashT * 0.68;
        }
        if (rivalStance === 'bowMeleeBash') {
          targetOffBZ -= Math.sin(clamp(rNorm / 0.26, 0, 1) * Math.PI) * 0.16;
          targetOffAZ -= postClashT * 0.68;
        }
        if (heroStance === 'gunKataWeave') {
          targetOffAX += Math.sin(rNorm * Math.PI * 3.4) * 0.52;
          targetOffAZ -= Math.sin(rNorm * Math.PI * 2.0) * 0.3;
        } else if (heroStance === 'rangedStrafe' || heroStance === 'hirenkyakuKite') {
          targetOffAX += Math.sin(rNorm * Math.PI * 2.0) * 0.72;
        }
        if (rivalStance === 'gunKataWeave') {
          targetOffBX -= Math.sin(rNorm * Math.PI * 3.4) * 0.52;
          targetOffBZ += Math.sin(rNorm * Math.PI * 2.0) * 0.3;
        } else if (rivalStance === 'rangedStrafe' || rivalStance === 'hirenkyakuKite') {
          targetOffBX -= Math.sin(rNorm * Math.PI * 2.0) * 0.72;
        }

        targetOrbitRad = THREE.MathUtils.degToRad((round.arenaOrbitDeg ?? 0) + beat2OrbitSnapDeg);

        // INSTANT Shunpo Flash-Step Entry: freeze ghosts at departure spot & warp-snap fighters immediately!
        if (!roundEntryFlashDone && round.flashStepEntry && rNorm >= 0.02) {
          roundEntryFlashDone = true;
          actorGroupA.getWorldPosition(tmpWorldA);
          actorGroupB.getWorldPosition(tmpWorldB);
          spawnWarpPillar(tmpWorldA, m.colorAHex);
          spawnWarpPillar(tmpWorldB, m.colorBHex);
          shunpoAnchorA.copy(currentOffA);
          shunpoAnchorB.copy(currentOffB);
          shunpoGhostHoldTimer = 0.26;
          instantSnapPositions = true;
          camWhipBoost = 1.0;
          combatAudioEngine.playTeleportShunpo(round.offsetA[1] > 0.5);
        }

        // Fire pooled flying arrows/bullets right before Beat 1 clash impact!
        if (!roundProjFired && rNorm >= 0.12) {
          roundProjFired = true;
          actorGroupA.getWorldPosition(tmpWorldA);
          actorGroupB.getWorldPosition(tmpWorldB);
          tmpWorldA.y += 1.32;
          tmpWorldB.y += 1.32;
          tmpMid.addVectors(tmpWorldA, tmpWorldB).multiplyScalar(0.5);

          if (round.firesProjectileA) {
            const originArr =
              m.weaponA === 'bow'
                ? heroRig.getBowReleaseOriginWorld()
                : m.weaponA === 'pistols'
                  ? heroRig.getPistolMuzzleWorld('R')
                  : null;
            if (originArr) tmpA.set(originArr[0], originArr[1], originArr[2]);
            else tmpA.copy(tmpWorldA);
            const targetPt = round.deflectsProjectile === 'both' ? tmpMid : tmpWorldB;
            spawnProjectileVolley(tmpA, targetPt, m.weaponA === 'bow', m.colorAHex, m.weaponA === 'pistols' ? 3 : 2, false);
            if (m.weaponA === 'bow') combatAudioEngine.playBowRelease('rapidStream');
            else if (m.weaponA === 'pistols') combatAudioEngine.playGunshot('dualCrossShot', false);
          }
          if (round.firesProjectileB) {
            const originArr =
              m.weaponB === 'bow'
                ? rivalRig.getBowReleaseOriginWorld()
                : m.weaponB === 'pistols'
                  ? rivalRig.getPistolMuzzleWorld('R')
                  : null;
            if (originArr) tmpB.set(originArr[0], originArr[1], originArr[2]);
            else tmpB.copy(tmpWorldB);
            const targetPt = round.deflectsProjectile === 'both' ? tmpMid : tmpWorldA;
            spawnProjectileVolley(tmpB, targetPt, m.weaponB === 'bow', m.colorBHex, m.weaponB === 'pistols' ? 3 : 2, false);
            if (m.weaponB === 'bow') combatAudioEngine.playBowRelease('rapidStream');
            else if (m.weaponB === 'pistols') combatAudioEngine.playGunshot('dualCrossShot', false);
          }
        }

        // Helper to fire a crisp clash impact at the right defender/midpoint position
        const fireRoundClashAt = (isSecondBeat: boolean) => {
          actorGroupA.getWorldPosition(tmpWorldA);
          actorGroupB.getWorldPosition(tmpWorldB);
          if (round.deflectsProjectile === 'B') {
            tmpMid.lerpVectors(tmpWorldA, tmpWorldB, 0.78);
            tmpMid.y = lerp(tmpWorldA.y, tmpWorldB.y, 0.78) + m.clashHeightM;
            spawnProjectileVolley(tmpMid, tmpWorldA, m.weaponA === 'bow', m.colorAHex, 3, true);
          } else if (round.deflectsProjectile === 'A') {
            tmpMid.lerpVectors(tmpWorldA, tmpWorldB, 0.22);
            tmpMid.y = lerp(tmpWorldA.y, tmpWorldB.y, 0.22) + m.clashHeightM;
            spawnProjectileVolley(tmpMid, tmpWorldB, m.weaponB === 'bow', m.colorBHex, 3, true);
          } else if (heroStance === 'bowShieldParry' || heroStance === 'bowMeleeBash') {
            tmpMid.lerpVectors(tmpWorldA, tmpWorldB, 0.34);
            tmpMid.y = lerp(tmpWorldA.y, tmpWorldB.y, 0.34) + m.clashHeightM;
          } else if (rivalStance === 'bowShieldParry' || rivalStance === 'bowMeleeBash') {
            tmpMid.lerpVectors(tmpWorldA, tmpWorldB, 0.66);
            tmpMid.y = lerp(tmpWorldA.y, tmpWorldB.y, 0.66) + m.clashHeightM;
          } else {
            tmpMid.addVectors(tmpWorldA, tmpWorldB).multiplyScalar(0.5);
            tmpMid.y += m.clashHeightM + (isSecondBeat ? 0.12 : 0);
          }
          clashHitCount += isSecondBeat ? 2 : 1;
          triggerClashBurst(tmpMid, round.clashType, m.colorAHex, m.colorBHex, false);
          if (isSecondBeat) {
            camWhipBoost = 0.65;
            fireImpactFlash(tugGauge >= 0 ? 'hero' : 'rival');
          }
          emitHudNow();
        };

        // Beat 1 Clash Impact (at rNorm = 0.25)
        if (!roundClashFired && rNorm >= 0.25) {
          roundClashFired = true;
          fireRoundClashAt(false);
        }

        // Beat 2 Counter-Deflect Impact (at rNorm = 0.67) — doubles the felt exchange speed while staying crystal clear!
        if (!roundSecondClashFired && rNorm >= 0.67) {
          roundSecondClashFired = true;
          fireRoundClashAt(true);
        }

        // Early QTE decisive victory or round advancement
        const earlyWin = mode === 'qte' && Math.abs(tugGauge) >= 99.5 && phaseElapsed > 1.05;
        if (earlyWin || roundElapsed >= ROUND_DUR) {
          if (earlyWin || roundIndex >= m.rounds.length - 1) {
            winner = tugGauge >= 0 ? 'hero' : 'rival';
            grade = computePerformanceGrade(winner === 'hero');
            inPerfectWindow = false;
            phase = 'finisher';
            phaseElapsed = 0;
            finisherRepulseFired = false;
            finisherImpactFired = false;
            finisherGroundSlamFired = false;
            finisherSlowMoTimer = 0;
            actorGroupA.getWorldPosition(tmpWorldA);
            actorGroupB.getWorldPosition(tmpWorldB);
            spawnWarpPillar(winner === 'hero' ? tmpWorldA : tmpWorldB, winner === 'hero' ? m.colorAHex : m.colorBHex);
            shunpoAnchorA.copy(currentOffA);
            shunpoAnchorB.copy(currentOffB);
            shunpoGhostHoldTimer = 0.24;
            camWhipBoost = 1.0;
            fireImpactFlash(winner === 'hero' ? 'hero' : 'rival');
            emitHudNow();
          } else {
            roundIndex++;
            roundElapsed = 0;
            roundClashFired = false;
            roundSecondClashFired = false;
            roundBeat1PerfectClaimed = false;
            roundBeat2PerfectClaimed = false;
            roundProjFired = false;
            roundEntryFlashDone = false;
            emitHudNow();
          }
        }
      } else if (phase === 'finisher') {
        const FIN_DUR = 2.15;
        phaseElapsed += dt;
        const fNorm = clamp(phaseElapsed / FIN_DUR, 0, 1);
        const heroWon = winner !== 'rival';
        const finSpec = heroWon ? m.finisherA : m.finisherB;
        const winWeapon = heroWon ? m.weaponA : m.weaponB;
        const loseWeapon = heroWon ? m.weaponB : m.weaponA;
        const isBowVsMeleeWin = winWeapon === 'bow' && (loseWeapon === 'sword' || loseWeapon === 'h2h');
        const winDist = finSpec.winnerStrikeDistM;
        vortexSpeedMult = fNorm < 0.45 ? 3.8 : 0.65;

        // If Quincy Bow beats a melee rusher:
        // Phase 1 (0.00..0.22): Blut Vene Bow-Shield Repulse blasts the melee fighter back!
        // Phase 2 (0.22..1.00): Instant Hirenkyaku-blink to sovereign range & fire Licht Regen / Heilig Pierce!
        if (isBowVsMeleeWin && fNorm < 0.22) {
          const repNorm = clamp(fNorm / 0.22, 0, 1);
          desiredFov = lerp(39, 51, repNorm);
          ghostIntensity = 0.8;
          if (heroWon) {
            heroTrack = resolveTrack('special_guard', 'bow');
            rivalTrack = resolveTrack(m.introClipIds[1], m.weaponB);
            heroStance = 'bowMeleeBash';
            heroImpactPulse = 1.0;
            heroFrameNorm = repNorm;
            loserDefeatMode = { side: 'rival', reaction: finSpec.loserReaction, progress: -1 + repNorm * 0.7 };
          } else {
            rivalTrack = resolveTrack('special_guard', 'bow');
            heroTrack = resolveTrack(m.introClipIds[0], m.weaponA);
            rivalStance = 'bowMeleeBash';
            rivalImpactPulse = 1.0;
            rivalFrameNorm = repNorm;
            loserDefeatMode = { side: 'hero', reaction: finSpec.loserReaction, progress: -1 + repNorm * 0.7 };
          }

          if (!finisherRepulseFired && fNorm >= 0.08) {
            finisherRepulseFired = true;
            actorGroupA.getWorldPosition(tmpWorldA);
            actorGroupB.getWorldPosition(tmpWorldB);
            tmpMid.addVectors(tmpWorldA, tmpWorldB).multiplyScalar(0.5);
            tmpMid.y += 1.3;
            triggerClashBurst(tmpMid, 'kiCatch', m.colorAHex, m.colorBHex, false);
            spawnWarpPillar(heroWon ? tmpWorldA : tmpWorldB, heroWon ? m.colorAHex : m.colorBHex);
            shunpoAnchorA.copy(currentOffA);
            shunpoAnchorB.copy(currentOffB);
            shunpoGhostHoldTimer = 0.24;
            combatAudioEngine.playTeleportShunpo(false);
          }

          if (heroWon) {
            targetOffAZ = lerp(-0.78, -winDist * 0.56, smoothstep(0.4, 1, repNorm));
            targetOffBZ = lerp(0.75, 1.5, repNorm);
          } else {
            targetOffBZ = lerp(0.78, winDist * 0.56, smoothstep(0.4, 1, repNorm));
            targetOffAZ = lerp(-0.75, -1.5, repNorm);
          }
        } else {
          const clipNorm = isBowVsMeleeWin ? clamp((fNorm - 0.22) / 0.78, 0, 1) : fNorm;
          const impactNorm = isBowVsMeleeWin ? 0.46 : 0.32;
          // Crisp slow-mo shatter right on finisher impact, explosive blur before & smooth follow-through after!
          const inFinHitstop = finisherSlowMoTimer > 0 || (fNorm >= impactNorm && fNorm <= impactNorm + 0.075);
          desiredFov = finisherSlowMoTimer > 0 ? 33.5 : inFinHitstop ? 35.5 : fNorm < impactNorm ? 52 : 42;
          ghostIntensity = fNorm < impactNorm + 0.14 ? 0.78 : clamp(1 - (fNorm - impactNorm - 0.14) * 3.0, 0, 0.5);

          if (heroWon) {
            heroTrack = resolveTrack(finSpec.clipId, m.weaponA);
            rivalTrack = resolveTrack(m.introClipIds[1], m.weaponB);
            heroFrameNorm = clipNorm;
            heroContactWindow = clipNorm >= 0.26 && clipNorm <= 0.62;
            heroHeavyFX = true;
          } else {
            rivalTrack = resolveTrack(finSpec.clipId, m.weaponB);
            heroTrack = resolveTrack(m.introClipIds[0], m.weaponA);
            rivalFrameNorm = clipNorm;
            rivalContactWindow = clipNorm >= 0.26 && clipNorm <= 0.62;
            rivalHeavyFX = true;
          }

          // Decisive Finisher Impact Shatter + Sakuga Slow-Mo Time Dilation!
          if (!finisherImpactFired && fNorm >= impactNorm) {
            finisherImpactFired = true;
            finisherSlowMoTimer = 0.24;
            clashHitCount += 3;
            const loserPos = heroWon
              ? actorGroupB.getWorldPosition(tmpWorldB)
              : actorGroupA.getWorldPosition(tmpWorldA);
            tmpMid.copy(loserPos);
            tmpMid.y += 1.25;
            triggerClashBurst(tmpMid, m.introClashType, m.colorAHex, m.colorBHex, true);
            fireImpactFlash('finisher');
            camWhipBoost = 0.95;
            if (heroWon && (m.weaponA === 'bow' || m.weaponA === 'pistols')) {
              actorGroupA.getWorldPosition(tmpWorldA);
              tmpWorldA.y += 1.32;
              spawnProjectileVolley(tmpWorldA, tmpMid, m.weaponA === 'bow', m.colorAHex, 5, false);
            } else if (!heroWon && (m.weaponB === 'bow' || m.weaponB === 'pistols')) {
              actorGroupB.getWorldPosition(tmpWorldB);
              tmpWorldB.y += 1.32;
              spawnProjectileVolley(tmpWorldB, tmpMid, m.weaponB === 'bow', m.colorBHex, 5, false);
            }
            emitHudNow();
          }

          // Articulated Skeletal Defeat Choreography + Physics-Matched World Trajectory!
          const reactT = fNorm < impactNorm ? -1 + fNorm / Math.max(0.05, impactNorm) : smoothstep(impactNorm, 0.96, fNorm);
          loserDefeatMode = {
            side: heroWon ? 'rival' : 'hero',
            reaction: finSpec.loserReaction,
            progress: reactT,
          };

          let loserPushDist = 0;
          let loserLiftY = 0;
          if (reactT >= 0) {
            if (finSpec.loserReaction === 'knockbackSpin') {
              // Launches back in an arc (0..0.58), slams floor at 0.58, skids to rest by 0.82!
              const flightT = clamp(reactT / 0.58, 0, 1);
              const skidT = smoothstep(0.58, 0.86, reactT);
              loserPushDist = flightT * 2.45 + skidT * 0.72;
              loserLiftY = reactT < 0.58 ? Math.sin(flightT * Math.PI) * 1.15 : 0;

              if (!finisherGroundSlamFired && reactT >= 0.58) {
                finisherGroundSlamFired = true;
                const lPos = heroWon
                  ? actorGroupB.getWorldPosition(tmpWorldB)
                  : actorGroupA.getWorldPosition(tmpWorldA);
                tmpMid.set(lPos.x, 0.06, lPos.z);
                spawnShockRing(tmpMid, heroWon ? m.colorAHex : m.colorBHex, 3.9, null, true);
                spawnSparks(tmpMid, 18, heroWon ? m.colorAHex : m.colorBHex, 0xffffff, 7.6);
                spawnGroundCraterAndDebris(tmpMid, heroWon ? m.colorAHex : m.colorBHex, false);
                cameraShakeIntensity = Math.max(cameraShakeIntensity, 0.25);
                combatAudioEngine.playGroundCraterSlam();
              }
            } else if (finSpec.loserReaction === 'skyLaunchDrop') {
              // Skyrockets 3.0m into 360 deg somersault (0..0.62), slams into crater floor at 0.62!
              const skyT = clamp(reactT / 0.62, 0, 1);
              loserPushDist = smoothstep(0, 0.72, reactT) * 2.25;
              loserLiftY = reactT < 0.62 ? Math.sin(skyT * Math.PI) * 3.05 : 0;

              if (!finisherGroundSlamFired && reactT >= 0.62) {
                finisherGroundSlamFired = true;
                const lPos = heroWon
                  ? actorGroupB.getWorldPosition(tmpWorldB)
                  : actorGroupA.getWorldPosition(tmpWorldA);
                tmpMid.set(lPos.x, 0.06, lPos.z);
                spawnShockRing(tmpMid, heroWon ? m.colorAHex : m.colorBHex, 4.9, null, true);
                spawnShockRing(tmpMid, 0xffffff, 3.0, null, true);
                spawnSparks(tmpMid, 24, heroWon ? m.colorAHex : m.colorBHex, 0xffe082, 9.6);
                spawnGroundCraterAndDebris(tmpMid, heroWon ? m.colorAHex : m.colorBHex, true);
                cameraShakeIntensity = Math.max(cameraShakeIntensity, 0.36);
                fireImpactFlash(heroWon ? 'hero' : 'rival');
                combatAudioEngine.playGroundCraterSlam();
              }
            } else {
              // 'shatterKneel': staggers back on feet (0..0.32), then drops cleanly onto one knee on the floor!
              loserPushDist = smoothstep(0, 0.42, reactT) * 1.38;
              loserLiftY = 0;

              if (!finisherGroundSlamFired && reactT >= 0.52) {
                finisherGroundSlamFired = true;
                const lPos = heroWon
                  ? actorGroupB.getWorldPosition(tmpWorldB)
                  : actorGroupA.getWorldPosition(tmpWorldA);
                tmpMid.set(lPos.x, 0.05, lPos.z);
                spawnShockRing(tmpMid, heroWon ? m.colorAHex : m.colorBHex, 2.5, null, true);
                spawnGroundCraterAndDebris(tmpMid, heroWon ? m.colorAHex : m.colorBHex, false);
                cameraShakeIntensity = Math.max(cameraShakeIntensity, 0.14);
                combatAudioEngine.playGroundCraterSlam();
              }
            }
          }

          if (heroWon) {
            targetOffAZ = -winDist * 0.48;
            targetOffAY = 0;
            targetOffBZ = winDist * 0.52 + loserPushDist;
            targetOffBY = loserLiftY;
          } else {
            targetOffBZ = winDist * 0.48;
            targetOffBY = 0;
            targetOffAZ = -winDist * 0.52 - loserPushDist;
            targetOffAY = loserLiftY;
          }
        }

        if (phaseElapsed >= FIN_DUR) {
          phase = 'ko_aura';
          phaseElapsed = 0;
          emitHudNow();
        }
      } else {
        // ko_aura: Winner holds final cold Shonen aura pose while defeated rival rests downed on the floor!
        phaseElapsed += dt;
        const heroWon = winner !== 'rival';
        const finSpec = heroWon ? m.finisherA : m.finisherB;
        vortexSpeedMult = 0.35;
        desiredFov = 41;
        ghostIntensity = 0;

        loserDefeatMode = {
          side: heroWon ? 'rival' : 'hero',
          reaction: finSpec.loserReaction,
          progress: 1.0,
        };

        const restDist = finSpec.loserReaction === 'shatterKneel' ? 2.15 : 3.25;
        if (heroWon) {
          heroTrack = resolveTrack(finSpec.clipId, m.weaponA);
          rivalTrack = resolveTrack(m.introClipIds[1], m.weaponB);
          heroFrameNorm = 0.98;
          targetOffAZ = -0.35;
          targetOffAY = 0;
          targetOffBZ = restDist;
          targetOffBY = 0;
        } else {
          rivalTrack = resolveTrack(finSpec.clipId, m.weaponB);
          heroTrack = resolveTrack(m.introClipIds[0], m.weaponA);
          rivalFrameNorm = 0.98;
          targetOffBZ = 0.35;
          targetOffBY = 0;
          targetOffAZ = -restDist;
          targetOffAY = 0;
        }

        // In Auto-Showcase mode, seamlessly loop into the next clash after 2.65s!
        if (mode === 'showcase' && phaseElapsed >= 2.65) {
          resetDuel(true);
        }
      }

      // Snappy hyperspace position updates (instant 88% warp cut on Shunpo flash-step entries!)
      if (instantSnapPositions) {
        currentOrbitRad = lerp(currentOrbitRad, targetOrbitRad, 0.88);
        currentOffA.lerp(tmpA.set(targetOffAX, targetOffAY, targetOffAZ), 0.88);
        currentOffB.lerp(tmpB.set(targetOffBX, targetOffBY, targetOffBZ), 0.88);
      } else {
        const speedRate = phase === 'clash_duel' ? 24 : 13;
        const posLerp = dt > 0 ? clamp(dt * speedRate, 0.12, 0.65) : 0.22;
        currentOrbitRad = lerp(currentOrbitRad, targetOrbitRad, posLerp * 0.9);
        currentOffA.lerp(tmpA.set(targetOffAX, targetOffAY, targetOffAZ), posLerp);
        currentOffB.lerp(tmpB.set(targetOffBX, targetOffBY, targetOffBZ), posLerp);
      }

      stagePivot.rotation.y = currentOrbitRad;
      actorGroupA.position.copy(currentOffA);
      actorGroupB.position.copy(currentOffB);

      // Clean grounded facing (+Z for Hero, -Z for Rival) — ALL KO tumbles/kneels now run on the real 22-bone skeleton!
      actorGroupA.rotation.set(0, 0, 0);
      actorGroupB.rotation.set(0, Math.PI, 0);

      // Apply solved Mixamo skeletal poses to both fighters
      const heroFrame = sampleTrackFrame(heroTrack, heroFrameNorm);
      const rivalFrame = sampleTrackFrame(rivalTrack, rivalFrameNorm);

      heroRig.applySolvedFrame(
        heroFrame,
        heroTrack.clip.limbs[0] ?? 'RH',
        phase !== 'ko_aura' && loserDefeatMode?.side !== 'hero',
        heroContactWindow,
        heroHeavyFX,
      );
      rivalRig.applySolvedFrame(
        rivalFrame,
        rivalTrack.clip.limbs[0] ?? 'RH',
        phase !== 'ko_aura' && loserDefeatMode?.side !== 'rival',
        rivalContactWindow,
        rivalHeavyFX,
      );

      // Prevent close-quarters melee root lunge from walking through the opponent!
      if (phase === 'intro_clash' || phase === 'clash_duel') {
        const halfGap = Math.max(0.45, Math.abs(currentOffB.z - currentOffA.z) * 0.44);
        heroRig.bones.Hips.position.z = clamp(heroRig.bones.Hips.position.z, -0.45, halfGap * 0.55);
        rivalRig.bones.Hips.position.z = clamp(rivalRig.bones.Hips.position.z, -0.45, halfGap * 0.55);
      }

      // Override defeated fighter with full articulated Shonen knockout choreography!
      if (loserDefeatMode) {
        if (loserDefeatMode.side === 'hero') {
          heroRig.applyDefeatReactionPose(loserDefeatMode.reaction, loserDefeatMode.progress, elapsedTotal);
        } else {
          rivalRig.applyDefeatReactionPose(loserDefeatMode.reaction, loserDefeatMode.progress, elapsedTotal);
        }
      }

      // Update world matrices & trigger Bow-Shield Parry / Bow Aiming / Dual Pistol Gun-Kata Weave FX
      stagePivot.updateMatrixWorld(true);
      actorGroupA.getWorldPosition(tmpWorldA);
      actorGroupB.getWorldPosition(tmpWorldB);
      tmpWorldA.y += 1.32;
      tmpWorldB.y += 1.32;

      if (loserDefeatMode?.side !== 'hero') {
        updateFighterWeaponFX(
          heroRig,
          m.weaponA,
          heroStance,
          tmpWorldB,
          heroFrameNorm,
          heroImpactPulse,
          phase === 'clash_duel' || (phase === 'finisher' && winner === 'hero'),
          heroHeavyFX,
          1,
          elapsedTotal,
        );
      }
      if (loserDefeatMode?.side !== 'rival') {
        updateFighterWeaponFX(
          rivalRig,
          m.weaponB,
          rivalStance,
          tmpWorldA,
          rivalFrameNorm,
          rivalImpactPulse,
          phase === 'clash_duel' || (phase === 'finisher' && winner === 'rival'),
          rivalHeavyFX,
          -1,
          elapsedTotal,
        );
      }

      // Update Trailing Additive Speed-Clone Afterimage Ghosts!
      if (dt > 0) {
        ghostSampleAccum += dt;
        if (ghostSampleAccum >= 0.018) {
          ghostSampleAccum = 0;
          ghostHistHead = (ghostHistHead + 1) % GHOST_HIST_LEN;
          const slotA = ghostHistA[ghostHistHead];
          slotA.x = currentOffA.x;
          slotA.y = currentOffA.y;
          slotA.z = currentOffA.z;
          slotA.frame = heroFrame;
          slotA.stance = heroStance;
          slotA.valid = true;

          const slotB = ghostHistB[ghostHistHead];
          slotB.x = currentOffB.x;
          slotB.y = currentOffB.y;
          slotB.z = currentOffB.z;
          slotB.frame = rivalFrame;
          slotB.stance = rivalStance;
          slotB.valid = true;
        }
      }

      const ghostLags = [2, 5, 9];
      const ghostBaseOpacities = [0.36, 0.21, 0.11];
      const holdFade = clamp(shunpoGhostHoldTimer / 0.26, 0, 1);
      const effectiveGhostStrength = Math.max(ghostIntensity, holdFade * 0.9);
      for (let g = 0; g < GHOST_COUNT; g++) {
        const idx = (ghostHistHead - ghostLags[g] + GHOST_HIST_LEN) % GHOST_HIST_LEN;
        const sampleA = ghostHistA[idx];
        const sampleB = ghostHistB[idx];
        const op = ghostBaseOpacities[g] * effectiveGhostStrength;

        if (op > 0.02 && sampleA.valid && sampleA.frame && loserDefeatMode?.side !== 'hero') {
          const ghA = heroGhosts[g];
          // During Shunpo flash-step hold, pin Ghost 0 & 1 at the departure spot so you see the vanish afterimage!
          if (holdFade > 0.1 && g < 2) {
            ghA.root.position.set(
              shunpoAnchorA.x + (g === 1 ? -0.14 : 0),
              shunpoAnchorA.y,
              shunpoAnchorA.z - g * 0.18,
            );
          } else {
            ghA.root.position.set(sampleA.x, sampleA.y, sampleA.z);
          }
          ghA.applySolvedFrame(sampleA.frame, 'RH', false, false, false);
          if (m.weaponA === 'bow') {
            if (sampleA.stance === 'bowShieldParry' || sampleA.stance === 'bowMeleeBash') {
              ghA.applyBowShieldParryPose(1.0, 0.2, 0, false, elapsedTotal);
            } else {
              ghA.applyBowShieldParryPose(0, 0, 0, false, elapsedTotal);
            }
          } else if (m.weaponA === 'pistols' && sampleA.stance === 'gunKataWeave') {
            ghA.applyGunKataWeavePose(elapsedTotal * 8.2 - g * 0.45, 0.85, false);
          }
          ghA.setGhostAppearance(m.colorAHex, op);
        } else {
          heroGhosts[g].setGhostAppearance(m.colorAHex, 0);
        }

        if (op > 0.02 && sampleB.valid && sampleB.frame && loserDefeatMode?.side !== 'rival') {
          const ghB = rivalGhosts[g];
          if (holdFade > 0.1 && g < 2) {
            ghB.root.position.set(
              shunpoAnchorB.x + (g === 1 ? 0.14 : 0),
              shunpoAnchorB.y,
              shunpoAnchorB.z + g * 0.18,
            );
          } else {
            ghB.root.position.set(sampleB.x, sampleB.y, sampleB.z);
          }
          ghB.applySolvedFrame(sampleB.frame, 'RH', false, false, false);
          if (m.weaponB === 'bow') {
            if (sampleB.stance === 'bowShieldParry' || sampleB.stance === 'bowMeleeBash') {
              ghB.applyBowShieldParryPose(1.0, 0.2, 0, false, elapsedTotal);
            } else {
              ghB.applyBowShieldParryPose(0, 0, 0, false, elapsedTotal);
            }
          } else if (m.weaponB === 'pistols' && sampleB.stance === 'gunKataWeave') {
            ghB.applyGunKataWeavePose(elapsedTotal * 8.2 + 1.7 - g * 0.45, 0.85, false);
          }
          ghB.setGhostAppearance(m.colorBHex, op);
        } else {
          rivalGhosts[g].setGhostAppearance(m.colorBHex, 0);
        }
      }

      // Animate Close-Range Kinetic Velocity Streaks right around the fighters!
      const streakActiveOpacity =
        phase === 'clash_duel' ? clamp(0.18 + ghostIntensity * 0.45, 0.12, 0.62) : phase === 'finisher' ? 0.28 : 0;
      for (let i = 0; i < closeStreaks.length; i++) {
        const cs = closeStreaks[i];
        if (streakActiveOpacity <= 0.02) {
          cs.mesh.visible = false;
          continue;
        }
        cs.mesh.visible = true;
        cs.zPos += cs.speed * (cs.sideFlag === 0 ? 1 : -1) * Math.max(0.5, vortexSpeedMult * 0.55) * (dt > 0 ? dt : rawDt * 0.15);
        if (cs.zPos > 3.2) cs.zPos -= 6.4;
        if (cs.zPos < -3.2) cs.zPos += 6.4;
        cs.mesh.position.set(Math.cos(cs.angle + elapsedTotal * 1.6) * cs.radius, cs.y, cs.zPos);
        cs.mesh.scale.set(1, 1, cs.len * clamp(vortexSpeedMult * 0.45, 0.7, 2.2));
        cs.mat.opacity = streakActiveOpacity * (1 - Math.abs(cs.zPos) / 3.4);
      }

      // Animate Twin Volumetric Rising Ki Flame Auras + Spinning Halos + Spirals!
      const heroPower = clamp(1.0 + (tugGauge / 100) * 0.52, 0.58, 1.65);
      const rivalPower = clamp(1.0 - (tugGauge / 100) * 0.52, 0.58, 1.65);
      const heroDown = (phase === 'ko_aura' || (phase === 'finisher' && finisherImpactFired)) && winner === 'rival';
      const rivalDown = (phase === 'ko_aura' || (phase === 'finisher' && finisherImpactFired)) && winner === 'hero';
      const auraFlickerA = 1 + Math.sin(elapsedTotal * 22) * 0.09 + Math.cos(elapsedTotal * 37) * 0.05;
      const auraFlickerB = 1 + Math.cos(elapsedTotal * 22) * 0.09 + Math.sin(elapsedTotal * 35) * 0.05;

      heroAuraHalo.rotation.z = elapsedTotal * 5.2;
      heroAuraHalo.scale.setScalar(heroPower * auraFlickerA);
      heroAuraMat.opacity = heroDown ? 0.05 : 0.52 * heroPower;
      heroFlamePillar.rotation.y = elapsedTotal * 6.5;
      heroFlamePillar.scale.set(heroPower * 0.92 * auraFlickerA, heroPower * (0.95 + Math.sin(elapsedTotal * 19) * 0.12), heroPower * 0.92);
      heroFlameMat.opacity = heroDown ? 0 : clamp(0.11 + (heroPower - 0.6) * 0.14 + (phase === 'clash_duel' ? 0.06 : 0), 0.06, 0.3);
      heroSpiralA.rotation.z = elapsedTotal * 8.4;
      heroSpiralB.rotation.z = -elapsedTotal * 7.2 + Math.PI;
      heroSpiralA.position.y = 0.35 + ((elapsedTotal * 1.8) % 1.45);
      heroSpiralB.position.y = 0.35 + ((elapsedTotal * 1.8 + 0.72) % 1.45);
      heroSpiralA.scale.setScalar(heroPower * 0.86);
      heroSpiralB.scale.setScalar(heroPower * 0.74);
      heroSpiralMat.opacity = heroDown ? 0 : clamp(0.24 + (heroPower - 0.7) * 0.32, 0.15, 0.62);

      rivalAuraHalo.rotation.z = -elapsedTotal * 5.2;
      rivalAuraHalo.scale.setScalar(rivalPower * auraFlickerB);
      rivalAuraMat.opacity = rivalDown ? 0.05 : 0.52 * rivalPower;
      rivalFlamePillar.rotation.y = -elapsedTotal * 6.5;
      rivalFlamePillar.scale.set(rivalPower * 0.92 * auraFlickerB, rivalPower * (0.95 + Math.cos(elapsedTotal * 19) * 0.12), rivalPower * 0.92);
      rivalFlameMat.opacity = rivalDown ? 0 : clamp(0.11 + (rivalPower - 0.6) * 0.14 + (phase === 'clash_duel' ? 0.06 : 0), 0.06, 0.3);
      rivalSpiralA.rotation.z = -elapsedTotal * 8.4;
      rivalSpiralB.rotation.z = elapsedTotal * 7.2 + Math.PI;
      rivalSpiralA.position.y = 0.35 + ((elapsedTotal * 1.8 + 0.36) % 1.45);
      rivalSpiralB.position.y = 0.35 + ((elapsedTotal * 1.8 + 1.08) % 1.45);
      rivalSpiralA.scale.setScalar(rivalPower * 0.86);
      rivalSpiralB.scale.setScalar(rivalPower * 0.74);
      rivalSpiralMat.opacity = rivalDown ? 0 : clamp(0.24 + (rivalPower - 0.7) * 0.32, 0.15, 0.62);

      // Animate Opposing Tug-of-War Clash Energy Sphere & Dual Pressure Cones!
      const showTugSphere =
        (phase === 'intro_clash' && introClashFired) || phase === 'clash_duel';
      tugClashGroup.visible = showTugSphere;
      if (showTugSphere) {
        const tugNorm = clamp(tugGauge / 100, -1, 1);
        const coreZ = lerp(currentOffA.z, currentOffB.z, 0.5 + tugNorm * 0.28);
        const coreY = lerp(currentOffA.y, currentOffB.y, 0.5) + m.clashHeightM;
        const coreX = lerp(currentOffA.x, currentOffB.x, 0.5);
        tugClashGroup.position.set(coreX, coreY, coreZ);
        const pulse = 0.85 + Math.sin(elapsedTotal * 34) * 0.18 + Math.abs(tugNorm) * 0.42;
        tugCoreMesh.scale.setScalar(pulse);
        tugShellMesh.scale.setScalar(pulse * 1.25);
        tugShellMesh.rotation.x = elapsedTotal * 7.5;
        tugShellMesh.rotation.y = elapsedTotal * 9.2;
        tugShellMat.color.setHex(tugGauge >= 0 ? m.colorAHex : m.colorBHex);
        const heroSpan = Math.max(0.22, Math.abs(coreZ - currentOffA.z) * 0.78);
        const rivalSpan = Math.max(0.22, Math.abs(currentOffB.z - coreZ) * 0.78);
        tugBeamHero.position.set(0, 0, -heroSpan * 0.5);
        tugBeamHero.scale.set(0.8 + heroPower * 0.35, 0.8 + heroPower * 0.35, heroSpan);
        tugBeamRival.position.set(0, 0, rivalSpan * 0.5);
        tugBeamRival.scale.set(0.8 + rivalPower * 0.35, 0.8 + rivalPower * 0.35, rivalSpan);
      }

      // Ambient crackling 3D lightning between fighters during tense clash_duel!
      ambientLightningCooldown -= rawDt;
      if (phase === 'clash_duel' && ambientLightningCooldown <= 0 && playing) {
        ambientLightningCooldown = 0.14 + Math.random() * 0.16;
        spawnLightningArc(
          tmpWorldA,
          tmpWorldB,
          Math.random() < 0.35 ? 0xffffff : tugGauge >= 0 ? m.colorAHex : m.colorBHex,
          0.32,
          0.11,
        );
      }

      // Animate Levitating Hyperspace Arena Rubble Shards!
      for (let i = 0; i < levitatingRocks.length; i++) {
        const lr = levitatingRocks[i];
        lr.angle += lr.orbitSpeed * Math.max(0.5, vortexSpeedMult * 0.35) * (dt > 0 ? dt : rawDt * 0.15);
        const lift = Math.sin(elapsedTotal * lr.bobFreq + i) * 0.28 + clamp(vortexSpeedMult * 0.12, 0, 0.45);
        lr.mesh.position.set(Math.cos(lr.angle) * lr.radius, lr.baseY + lift, Math.sin(lr.angle) * lr.radius);
        lr.mesh.rotation.x += lr.rotSpeed.x * rawDt;
        lr.mesh.rotation.y += lr.rotSpeed.y * rawDt;
        lr.mesh.rotation.z += lr.rotSpeed.z * rawDt;
      }

      // Dynamic Hyperspace Atmosphere Tint reacting to spiritual pressure dominance!
      const domStrength =
        phase === 'finisher' || phase === 'ko_aura'
          ? 0.22
          : clamp((Math.abs(tugGauge) - 20) / 80, 0, 1) * 0.18;
      const domColorHex =
        phase === 'finisher' || phase === 'ko_aura'
          ? winner === 'rival'
            ? m.colorBHex
            : m.colorAHex
          : tugGauge >= 0
            ? m.colorAHex
            : m.colorBHex;
      tintColorScratch.setHex(domColorHex);
      targetBgColor.copy(baseBgColor).lerp(tintColorScratch, domStrength);
      (scene.background as THREE.Color).lerp(targetBgColor, clamp(rawDt * 4.5, 0.04, 0.22));
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(scene.background as THREE.Color);
      }
      heroRimLight.intensity = 4.2 + (heroPower - 1) * 4.5;
      rivalRimLight.intensity = 4.2 + (rivalPower - 1) * 4.5;

      // Update normalized vortex intensity for HUD radial speed-lines
      vortexIntensityHud =
        phase === 'clash_duel'
          ? clamp((vortexSpeedMult - 0.5) / 4.2, 0.15, 1.0)
          : phase === 'finisher'
            ? finisherSlowMoTimer > 0
              ? 1.0
              : 0.6
            : phase === 'intro_clash'
              ? 0.72
              : 0;

      // Animate Hyperspace Speed-Line Vortex!
      vortexGroup.rotation.y = currentOrbitRad + elapsedTotal * 0.45;
      for (let i = 0; i < speedLines.length; i++) {
        const sl = speedLines[i];
        sl.zOffset += sl.speed * vortexSpeedMult * (dt > 0 ? dt : rawDt * 0.15);
        if (sl.zOffset > 12) sl.zOffset -= 24;
        sl.mesh.position.set(
          Math.cos(sl.angle) * sl.radius,
          sl.y,
          Math.sin(sl.angle) * sl.radius * 0.55 + sl.zOffset,
        );
        sl.mesh.scale.set(1, 1, sl.baseLen * clamp(0.75 + vortexSpeedMult * 0.35, 0.8, 2.6));
        sl.mat.opacity = clamp(0.18 + vortexSpeedMult * 0.13, 0.15, 0.72);
      }

      // Animate Central Clash Starburst
      if (burstFlashTimer > 0) {
        burstFlashTimer = Math.max(0, burstFlashTimer - rawDt);
        const ratio = burstFlashTimer / 0.28;
        clashBurstGroup.rotation.y += rawDt * 15;
        clashBurstGroup.rotation.z -= rawDt * 11;
        clashBurstGroup.scale.setScalar(0.68 + (1 - clamp(ratio, 0, 1)) * 1.05);
        burstCoreMat.opacity = clamp(ratio * 1.4, 0, 1);
        burstRayMatA.opacity = clamp(ratio * 1.2, 0, 0.95);
        burstRayMatB.opacity = clamp(ratio * 1.2, 0, 0.95);
        clashCoreLight.intensity = clamp(ratio * 14, 0, 16);
        if (burstFlashTimer <= 0) {
          clashBurstGroup.visible = false;
          clashCoreLight.intensity = 0;
        }
      }

      // Update Crackling 3D Lightning Bolts
      for (let i = 0; i < lightningBolts.length; i++) {
        const lb = lightningBolts[i];
        if (lb.life > 0) {
          lb.life = Math.max(0, lb.life - rawDt);
          lb.mat.opacity = clamp(lb.life / lb.maxLife, 0, 1);
          if (lb.life <= 0) lb.line.visible = false;
        }
      }

      // Update Shattered Crater Debris Chunks (gravity + arena floor bounce!)
      for (let i = 0; i < debrisChunks.length; i++) {
        const dc = debrisChunks[i];
        if (dc.life > 0) {
          dc.life = Math.max(0, dc.life - rawDt);
          dc.mesh.position.addScaledVector(dc.vel, rawDt);
          dc.vel.y -= 15.5 * rawDt;
          if (dc.mesh.position.y < 0.08) {
            dc.mesh.position.y = 0.08;
            dc.vel.y = Math.abs(dc.vel.y) * 0.34;
            dc.vel.x *= 0.72;
            dc.vel.z *= 0.72;
          }
          dc.mesh.rotation.x += dc.rotVel.x * rawDt;
          dc.mesh.rotation.y += dc.rotVel.y * rawDt;
          dc.mesh.rotation.z += dc.rotVel.z * rawDt;
          if (dc.life < 0.25) {
            dc.mesh.scale.multiplyScalar(clamp(1 - rawDt * 3.5, 0.6, 1));
          }
          if (dc.life <= 0) dc.mesh.visible = false;
        }
      }

      // Pulse persistent crater ember glow gently during ko_aura
      if (craterGroup.visible) {
        craterRingMat.opacity = 0.52 + Math.sin(elapsedTotal * 6) * 0.16;
        craterCrackMat.opacity = 0.62 + Math.cos(elapsedTotal * 7.5) * 0.18;
      }

      // Update Shockwave Rings
      for (let i = 0; i < shockRings.length; i++) {
        const sr = shockRings[i];
        if (sr.life > 0) {
          sr.life = Math.max(0, sr.life - rawDt);
          const u = 1 - sr.life / sr.maxLife;
          sr.mesh.scale.setScalar(lerp(0.35, sr.maxScale, 1 - Math.pow(1 - u, 2)));
          sr.mat.opacity = (1 - u) * 0.85;
          if (sr.life <= 0) sr.mesh.visible = false;
        }
      }

      // Update Sparks
      for (let i = 0; i < sparks.length; i++) {
        const sp = sparks[i];
        if (sp.life > 0) {
          sp.life = Math.max(0, sp.life - rawDt);
          sp.mesh.position.addScaledVector(sp.vel, rawDt);
          sp.vel.y -= 9.5 * rawDt;
          const u = sp.life / sp.maxLife;
          sp.mat.opacity = u;
          tmpDir.copy(sp.vel).normalize();
          if (tmpDir.lengthSq() > 0.01) {
            tmpLookQuat.setFromUnitVectors(zAxis, tmpDir);
            sp.mesh.quaternion.copy(tmpLookQuat);
          }
          if (sp.life <= 0) sp.mesh.visible = false;
        }
      }

      // Update Flying & Deflected Projectiles
      for (let i = 0; i < projectiles.length; i++) {
        const pr = projectiles[i];
        if (pr.life > 0) {
          pr.life = Math.max(0, pr.life - rawDt);
          pr.pos.addScaledVector(pr.vel, rawDt);
          pr.mesh.position.copy(pr.pos);
          pr.mat.opacity = clamp((pr.life / pr.maxLife) * 1.4, 0, 1);
          if (pr.life <= 0) pr.mesh.visible = false;
        }
      }

      // Update Shunpo Vanish Pillars
      for (let i = 0; i < warpPillars.length; i++) {
        const wp = warpPillars[i];
        if (wp.life > 0) {
          wp.life = Math.max(0, wp.life - rawDt);
          const u = 1 - wp.life / wp.maxLife;
          wp.mesh.scale.set(lerp(1.15, 0.2, u), lerp(1.0, 1.55, u), lerp(1.15, 0.2, u));
          wp.mat.opacity = (1 - u) * 0.72;
          if (wp.life <= 0) wp.mesh.visible = false;
        }
      }

      // 10. Dynamic DBZ Budokai Speed Camera (3 Styles + FOV Kick + Dutch Roll + Whip-Pan!)
      const nextFov = lerp(currentCamFov, desiredFov, clamp(rawDt * 12, 0.08, 0.42));
      if (Math.abs(nextFov - currentCamFov) > 0.04) {
        currentCamFov = nextFov;
        camera.fov = currentCamFov;
        camera.updateProjectionMatrix();
      }

      let desiredDutchRollRad = 0;
      if (!userDraggingCamera && manualOrbitHoldSec <= 0) {
        const separation = tmpWorldA.distanceTo(tmpWorldB);
        const avgY = (tmpWorldA.y + tmpWorldB.y) * 0.5;
        let camAngle = currentOrbitRad + Math.PI * 0.42 + elapsedTotal * (orbitEnabled ? 0.78 : 0.34);
        let camRadius = clamp(2.85 + separation * 0.7, 3.2, 6.8);
        let camHeight = avgY + 0.52;

        if (camStyle === 'side25d') {
          // Classic DBZ Budokai perpendicular 2.5D side-view framing both fighters left vs right!
          camAngle = currentOrbitRad + Math.PI * 0.5;
          camRadius = clamp(3.25 + separation * 0.76, 3.55, 6.8);
          camHeight = avgY + 0.22;
          desiredDutchRollRad = phase === 'clash_duel' ? clamp((tugGauge / 100) * 0.06, -0.06, 0.06) : 0;
          tmpTargetDesired.addVectors(tmpWorldA, tmpWorldB).multiplyScalar(0.5);
        } else if (camStyle === 'orbit360') {
          camAngle = currentOrbitRad + Math.PI * 0.42 + elapsedTotal * 1.15;
          camRadius = clamp(2.9 + separation * 0.68, 3.2, 6.5);
          camHeight = avgY + 0.58 + Math.sin(elapsedTotal * 1.8) * 0.35;
          desiredDutchRollRad = phase === 'clash_duel' ? 0.06 : 0;
          tmpTargetDesired.addVectors(tmpWorldA, tmpWorldB).multiplyScalar(0.5);
        } else {
          // 'director' — Dynamic Sakuga Anime Director Cuts per round!
          if (phase === 'intro_clash') {
            camAngle = Math.PI * 0.46 + phaseElapsed * 0.62;
            camRadius = clamp(2.35 + separation * 0.54, 2.75, 5.4);
            camHeight = avgY - 0.05;
            desiredDutchRollRad = -0.095;
            tmpTargetDesired.addVectors(tmpWorldA, tmpWorldB).multiplyScalar(0.5);
          } else if (phase === 'clash_duel') {
            const cutMod = roundIndex % 4;
            if (cutMod === 0) {
              // Low heroic angle looking upward across clash sparks
              camAngle = currentOrbitRad + 0.92 + roundElapsed * 0.42;
              camRadius = clamp(2.75 + separation * 0.64, 3.05, 6.0);
              camHeight = avgY - 0.14;
              desiredDutchRollRad = 0.085;
            } else if (cutMod === 1) {
              // Sweeping rival-side counter cut
              camAngle = currentOrbitRad - 0.88 - roundElapsed * 0.48;
              camRadius = clamp(2.85 + separation * 0.62, 3.15, 6.1);
              camHeight = avgY + 0.32;
              desiredDutchRollRad = -0.09;
            } else if (cutMod === 2) {
              // High dramatic orbital aerial swoop
              camAngle = currentOrbitRad + Math.PI * 0.55 + roundElapsed * 0.85;
              camRadius = clamp(3.35 + separation * 0.68, 3.6, 6.8);
              camHeight = avgY + 1.45;
              desiredDutchRollRad = 0.055;
            } else {
              // Blistering tight low cross-angle for final exchange!
              camAngle = currentOrbitRad + Math.PI * 0.38 + roundElapsed * 0.65;
              camRadius = clamp(2.55 + separation * 0.56, 2.85, 5.6);
              camHeight = avgY + 0.08;
              desiredDutchRollRad = -0.11;
            }
            tmpTargetDesired.addVectors(tmpWorldA, tmpWorldB).multiplyScalar(0.5);
          } else if (phase === 'finisher') {
            const focusPos = winner === 'rival' ? tmpWorldB : tmpWorldA;
            tmpTargetDesired.lerpVectors(focusPos, tmpMid.addVectors(tmpWorldA, tmpWorldB).multiplyScalar(0.5), 0.46);
            camAngle = currentOrbitRad + (winner === 'rival' ? -0.78 : 0.78) + phaseElapsed * 0.48;
            camRadius = finisherSlowMoTimer > 0 ? 2.75 : clamp(3.05 + separation * 0.46, 3.3, 6.1);
            camHeight = finisherSlowMoTimer > 0 ? avgY - 0.1 : avgY + 0.36;
            desiredDutchRollRad = finisherSlowMoTimer > 0 ? (winner === 'rival' ? -0.12 : 0.12) : 0.04;
          } else {
            // ko_aura: Frame winner heroically while keeping the cratered defeated rival visible downrange!
            const winPos = winner === 'rival' ? tmpWorldB : tmpWorldA;
            const losePos = winner === 'rival' ? tmpWorldA : tmpWorldB;
            tmpTargetDesired.lerpVectors(winPos, losePos, 0.28);
            tmpTargetDesired.y = 1.02;
            camAngle = currentOrbitRad + (winner === 'rival' ? Math.PI + 0.55 : 0.55) + phaseElapsed * 0.42;
            camRadius = 3.55;
            camHeight = 1.38;
            desiredDutchRollRad = 0;
          }
        }

        // In side25d / orbit360, still give ko_aura its heroic winner framing
        if (camStyle !== 'director' && phase === 'ko_aura') {
          const winPos = winner === 'rival' ? tmpWorldB : tmpWorldA;
          const losePos = winner === 'rival' ? tmpWorldA : tmpWorldB;
          tmpTargetDesired.lerpVectors(winPos, losePos, 0.28);
          tmpTargetDesired.y = 1.02;
          desiredDutchRollRad = 0;
        }

        tmpCamDesired.set(
          tmpTargetDesired.x + Math.sin(camAngle) * camRadius,
          camHeight,
          tmpTargetDesired.z + Math.cos(camAngle) * camRadius,
        );

        const camSmooth = clamp(rawDt * (5.8 + camWhipBoost * 6.5), 0.06, 0.38);
        camera.position.lerp(tmpCamDesired, camSmooth);
        controls.target.lerp(tmpTargetDesired, camSmooth * 1.25);
      }

      // Smooth Dutch-angle roll via camera.up (levels back cleanly when dragging or in ko_aura)
      currentDutchRollRad = lerp(currentDutchRollRad, desiredDutchRollRad, clamp(rawDt * 7.5, 0.06, 0.25));
      camera.up.set(Math.sin(currentDutchRollRad), Math.cos(currentDutchRollRad), 0);

      // Damped Shonen impact camera shake
      if (cameraShakeIntensity > 0.004) {
        camera.position.x += (Math.random() - 0.5) * cameraShakeIntensity;
        camera.position.y += (Math.random() - 0.5) * cameraShakeIntensity * 0.7;
        cameraShakeIntensity *= Math.pow(0.015, rawDt);
      } else {
        cameraShakeIntensity = 0;
      }

      controls.update();
      renderer.render(scene, camera);

      // Throttled HUD updates (~16Hz) so React stays silky smooth
      hudEmitTimer += rawDt;
      if (hudEmitTimer >= 0.06) {
        hudEmitTimer = 0;
        emitHudNow();
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('end', onControlEnd);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      heroRig.dispose();
      rivalRig.dispose();
      for (let i = 0; i < GHOST_COUNT; i++) {
        heroGhosts[i].dispose();
        rivalGhosts[i].dispose();
      }
      for (const d of disposables) d.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="h-full w-full cursor-grab active:cursor-grabbing"
      aria-label="3D Shonen Burst Zone Hyperspace Clash Viewport"
    />
  );
};
