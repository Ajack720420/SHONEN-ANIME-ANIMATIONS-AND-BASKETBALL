import * as THREE from 'three';
import { BoneName } from '../animation/rigSpec';
import {
  COMBAT_BONE_DEFS,
  COMBAT_BONE_MAP,
  CombatHandPose,
  CombatSolvedFrame,
  LimbCode,
} from './combatRigSpec';

export interface FighterRigInstance {
  root: THREE.Group;
  bones: Record<BoneName, THREE.Group>;
  boneOverlayGroup: THREE.Group;
  trailLine: THREE.Mesh;
  reachMarker: THREE.Group;
  applySolvedFrame: (
    frame: CombatSolvedFrame,
    activeLimb: LimbCode,
    showTrail: boolean,
    isContactWindow: boolean,
    isHeavySequence?: boolean,
  ) => void;
  setBoneOverlayMode: (visible: boolean, xray: boolean) => void;
  setSwordMode: (visible: boolean, side: 'R' | 'L') => void;
  setBowMode: (visible: boolean, side: 'L' | 'R') => void;
  setPistolsMode: (visible: boolean) => void;
  setSwordIKHandleVisible: (visible: boolean) => void;
  getSwordTipWorld: () => [number, number, number] | null;
  getBowReleaseOriginWorld: () => [number, number, number] | null;
  getPistolMuzzleWorld: (side: 'L' | 'R') => [number, number, number] | null;
  updateBowChargeState: (
    drawTension: number,
    isHeavyCharge: boolean,
    isReleaseFlash: boolean,
    aimDirWorld?: [number, number, number] | null,
    timeSec?: number,
  ) => void;
  updateDualPistolsState: (
    leftFirePulse: number,
    rightFirePulse: number,
    aimTargetWorld: [number, number, number],
    aimBlend: number,
    isHeavyCharge: boolean,
    timeSec?: number,
  ) => void;
  applyProceduralAimTarget: (
    targetWorld: [number, number, number],
    weight: number,
    mode: 'bow' | 'pistols',
  ) => void;
  /** Defensive Quincy Reishi Bow-Shield guard & melee bow-limb riposte stance! */
  applyBowShieldParryPose: (
    weight: number,
    impactPulse: number,
    parryTilt: number,
    isCounterBash: boolean,
    timeSec?: number,
  ) => void;
  /** Matrix / Equilibrium Dual-Pistol slip, duck, and lateral weave evasion while firing! */
  applyGunKataWeavePose: (
    weavePhase: number,
    intensity: number,
    isFiring: boolean,
  ) => void;
  /** Full skeletal Shonen hit-reaction & knockout choreography (replaces rigid plank tilting!) */
  applyDefeatReactionPose: (
    reaction: 'knockbackSpin' | 'skyLaunchDrop' | 'shatterKneel',
    progress: number,
    timeSec?: number,
  ) => void;
  /** Tints & fades translucent additive speed-clone afterimage ghosts (no-op on standard rigs) */
  setGhostAppearance: (colorHex: number, opacity: number) => void;
  resetTrail: () => void;
  dispose: () => void;
}

const TRAIL_POINTS = 26;

/**
 * Generates a subtle woven martial-arts cotton gi texture so the fabric catches studio light
 * with organic micro-texture instead of looking like flat plastic.
 */
function createGiFabricTexture(baseHex: string, foldHex: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  // Fine horizontal & vertical martial-arts heavy cotton weave
  ctx.fillStyle = foldHex;
  for (let y = 0; y < size; y += 4) {
    ctx.globalAlpha = 0.08;
    ctx.fillRect(0, y, size, 1);
  }
  for (let x = 0; x < size; x += 4) {
    ctx.globalAlpha = 0.06;
    ctx.fillRect(x, 0, 1, size);
  }

  // Subtle vertical cloth-fold shading bands
  const grad = ctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0, 'rgba(0,0,0,0.08)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.06)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0.06)');
  grad.addColorStop(0.75, 'rgba(255,255,255,0.05)');
  grad.addColorStop(1, 'rgba(0,0,0,0.08)');
  ctx.globalAlpha = 1;
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a crisp circular martial-arts tournament crest emblem (gold/cream disc with bold dark brushstroke kanji-inspired mark).
 */
function createMartialCrestTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#fff5dc';
  ctx.fillRect(0, 0, size, size);

  // Outer crimson/gold ring
  ctx.strokeStyle = '#15213c';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(128, 128, 114, 0, Math.PI * 2);
  ctx.stroke();

  // Bold stylized martial emblem strokes ("武" inspired geometric calligraphy)
  ctx.strokeStyle = '#131824';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 16;

  // Top horizontal bar
  ctx.beginPath();
  ctx.moveTo(68, 72);
  ctx.lineTo(186, 68);
  ctx.stroke();

  // Mid horizontal bar
  ctx.beginPath();
  ctx.moveTo(56, 112);
  ctx.lineTo(198, 108);
  ctx.stroke();

  // Left vertical leg
  ctx.beginPath();
  ctx.moveTo(88, 112);
  ctx.lineTo(84, 184);
  ctx.stroke();

  // Bottom flourish
  ctx.beginPath();
  ctx.moveTo(62, 186);
  ctx.lineTo(136, 174);
  ctx.stroke();

  // Sweeping martial diagonal stroke on right
  ctx.beginPath();
  ctx.moveTo(136, 56);
  ctx.quadraticCurveTo(148, 134, 192, 188);
  ctx.stroke();

  // Accent dot
  ctx.fillStyle = '#d9381e';
  ctx.beginPath();
  ctx.arc(178, 86, 10, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Helper to create a smooth anatomical LatheGeometry from [radius, y] profile pairs.
 * Built along local Y so it aligns directly with limb/torso axes.
 */
function createLatheProfile(
  profile: Array<[number, number]>,
  segments = 18,
  scaleX = 1,
  scaleZ = 1,
): THREE.BufferGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0005, r), y));
  const geo = new THREE.LatheGeometry(pts, segments);
  if (scaleX !== 1 || scaleZ !== 1) {
    geo.scale(scaleX, 1, scaleZ);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds sculpted, articulated 5-finger visual hands for all 4 CombatHandPose presets:
 *   - tightFist:  rounded metacarpal palm + 4 distinct curled finger cylinders + locking thumb
 *   - guardReady: compact martial guard fist with slightly open knuckle ridge
 *   - openPalm:   flat sculpted palm + 4 fanned tapered fingers + abducted thumb (Ki Cannon!)
 *   - knifeHand:  sleek aligned straight karate-chop blade hand + tucked thumb
 */
function createSculptedHandVisuals(
  side: 'L' | 'R',
  skinMat: THREE.Material,
  shadowSkinMat: THREE.Material,
  wrapMat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
): { group: THREE.Group; setPose: (pose: CombatHandPose) => void } {
  const s = side === 'L' ? 1 : -1;
  const group = new THREE.Group();

  // Wrist joint ball + athletic wrap cuff
  const wristBallGeo = new THREE.SphereGeometry(0.032, 12, 10);
  const cuffGeo = new THREE.CylinderGeometry(0.036, 0.033, 0.045, 14);
  disposables.push(wristBallGeo, cuffGeo);

  const wristBall = new THREE.Mesh(wristBallGeo, skinMat);
  wristBall.scale.set(0.88, 1.0, 1.05);
  group.add(wristBall);

  const cuff = new THREE.Mesh(cuffGeo, wrapMat);
  cuff.position.set(0, 0.018, 0);
  cuff.scale.set(0.92, 1, 1.08);
  group.add(cuff);

  // Shared sculpted palm profile
  const palmGeo = new THREE.CapsuleGeometry(0.025, 0.044, 6, 12);
  const fingerCurlGeo = new THREE.CapsuleGeometry(0.0105, 0.028, 5, 8);
  const fingerLongGeo = new THREE.CapsuleGeometry(0.0092, 0.056, 5, 8);
  const thumbGeo = new THREE.CapsuleGeometry(0.0115, 0.032, 5, 8);
  disposables.push(palmGeo, fingerCurlGeo, fingerLongGeo, thumbGeo);

  // 1. TIGHT FIST
  const fistGroup = new THREE.Group();
  const fistPalm = new THREE.Mesh(palmGeo, skinMat);
  fistPalm.scale.set(1.02, 1.0, 1.45);
  fistPalm.position.set(0, -0.048, 0.004);
  fistPalm.castShadow = true;
  fistGroup.add(fistPalm);

  for (let i = 0; i < 4; i++) {
    const fz = (1.5 - i) * 0.019;
    const fMesh = new THREE.Mesh(fingerCurlGeo, i % 2 === 0 ? skinMat : shadowSkinMat);
    fMesh.position.set(-s * 0.016, -0.072 + Math.abs(i - 1.5) * 0.003, fz);
    fMesh.rotation.z = s * 1.12;
    fMesh.castShadow = true;
    fistGroup.add(fMesh);
  }
  const fistThumb = new THREE.Mesh(thumbGeo, shadowSkinMat);
  fistThumb.position.set(-s * 0.026, -0.058, 0.03);
  fistThumb.rotation.set(0.85, 0, s * 0.65);
  fistGroup.add(fistThumb);
  group.add(fistGroup);

  // 2. GUARD READY (compact semi-closed martial guard hand)
  const guardGroup = new THREE.Group();
  const guardPalm = new THREE.Mesh(palmGeo, skinMat);
  guardPalm.scale.set(0.92, 1.05, 1.48);
  guardPalm.position.set(0, -0.05, 0.004);
  guardPalm.castShadow = true;
  guardGroup.add(guardPalm);

  for (let i = 0; i < 4; i++) {
    const fz = (1.5 - i) * 0.0195;
    const fMesh = new THREE.Mesh(fingerCurlGeo, skinMat);
    fMesh.scale.set(0.95, 1.22, 0.95);
    fMesh.position.set(-s * 0.015, -0.085, fz);
    fMesh.rotation.z = s * 0.62;
    fMesh.castShadow = true;
    guardGroup.add(fMesh);
  }
  const guardThumb = new THREE.Mesh(thumbGeo, shadowSkinMat);
  guardThumb.position.set(-s * 0.024, -0.054, 0.036);
  guardThumb.rotation.set(0.55, 0, s * 0.45);
  guardGroup.add(guardThumb);
  group.add(guardGroup);

  // 3. OPEN PALM (splayed Ki Palm Cannon hand)
  const openGroup = new THREE.Group();
  const openPalm = new THREE.Mesh(palmGeo, skinMat);
  openPalm.scale.set(0.72, 1.08, 1.52);
  openPalm.position.set(0, -0.05, 0.002);
  openPalm.castShadow = true;
  openGroup.add(openPalm);

  const fingerLens = [0.96, 1.08, 1.0, 0.82];
  for (let i = 0; i < 4; i++) {
    const spread = (1.5 - i) * 0.16;
    const fz = (1.5 - i) * 0.022;
    const fMesh = new THREE.Mesh(fingerLongGeo, skinMat);
    fMesh.scale.set(1, fingerLens[i], 1);
    fMesh.position.set(0, -0.112 - (fingerLens[i] - 0.9) * 0.02, fz * 1.15);
    fMesh.rotation.x = spread;
    fMesh.castShadow = true;
    openGroup.add(fMesh);
  }
  const openThumb = new THREE.Mesh(thumbGeo, skinMat);
  openThumb.scale.set(1, 1.15, 1);
  openThumb.position.set(-s * 0.012, -0.068, 0.054);
  openThumb.rotation.set(0.82, 0, s * 0.25);
  openGroup.add(openThumb);
  group.add(openGroup);

  // 4. KNIFE HAND (razor-flat karate chop hand)
  const knifeGroup = new THREE.Group();
  const knifePalm = new THREE.Mesh(palmGeo, skinMat);
  knifePalm.scale.set(0.68, 1.1, 1.48);
  knifePalm.position.set(0, -0.052, 0.002);
  knifePalm.castShadow = true;
  knifeGroup.add(knifePalm);

  for (let i = 0; i < 4; i++) {
    const fz = (1.5 - i) * 0.0175;
    const fMesh = new THREE.Mesh(fingerLongGeo, skinMat);
    fMesh.scale.set(0.95, fingerLens[i], 0.95);
    fMesh.position.set(0, -0.115 - (fingerLens[i] - 0.9) * 0.018, fz);
    fMesh.castShadow = true;
    knifeGroup.add(fMesh);
  }
  const knifeThumb = new THREE.Mesh(thumbGeo, shadowSkinMat);
  knifeThumb.position.set(-s * 0.02, -0.056, 0.032);
  knifeThumb.rotation.set(0.35, 0, s * 0.52);
  knifeGroup.add(knifeThumb);
  group.add(knifeGroup);

  const setPose = (pose: CombatHandPose) => {
    fistGroup.visible = pose === 'tightFist';
    guardGroup.visible = pose === 'guardReady';
    openGroup.visible = pose === 'openPalm';
    knifeGroup.visible = pose === 'knifeHand';
  };

  setPose('guardReady');
  return { group, setPose };
}

/**
 * Generates a crisp procedural katana tsuka-ito diamond wrap texture (obsidian cotton wrap
 * over deep crimson samegawa rayskin diamonds) for the Zanpakuto hilt.
 */
function createTsukaWrapTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Crimson rayskin base (samegawa)
  ctx.fillStyle = '#991b22';
  ctx.fillRect(0, 0, size, size);

  // Subtle pebbled rayskin dots
  ctx.fillStyle = '#d94848';
  for (let y = 4; y < size; y += 8) {
    for (let x = 4; x < size; x += 8) {
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.arc(x + ((y / 8) % 2) * 4, y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  // Overlapping obsidian-black diamond tsuka-ito cloth bands
  const step = 32;
  ctx.strokeStyle = '#0e1118';
  ctx.lineWidth = 14;
  for (let i = -size; i < size * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i + size, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
  }

  // Subtle highlight thread along cloth edges
  ctx.strokeStyle = '#242b3d';
  ctx.lineWidth = 2;
  for (let i = -size; i < size * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i + 5, 0);
    ctx.lineTo(i + size + 5, size);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  tex.needsUpdate = true;
  return tex;
}

interface ZanpakutoBuild {
  group: THREE.Group;
  tipMarker: THREE.Object3D;
  midMarker: THREE.Object3D;
  reiatsuMat: THREE.MeshBasicMaterial;
}

/**
 * Builds a composite 9-part Bleach Zanpakuto (Tensa Zangetsu / Soul Reaper Katana)
 * aligned in local grip space:
 *  - Hilt runs along local Z (-0.23m .. +0.08m), centered at hand palm (0,0,0)
 *  - Blade extends forward along local +Z (+0.09m .. +1.08m, 99cm katana blade)
 *  - Cutting edge (ha) faces -Y (leading edge of swing), subtle katana curve (sori) arches +Y
 */
function buildZanpakutoSword(disposables: Array<{ dispose: () => void }>): ZanpakutoBuild {
  const group = new THREE.Group();
  group.name = 'BleachZanpakuto';

  const wrapTex = createTsukaWrapTexture();
  if (wrapTex) disposables.push(wrapTex);

  const tsukaMat = new THREE.MeshStandardMaterial({
    ...(wrapTex ? { map: wrapTex } : {}),
    color: wrapTex ? 0xffffff : 0x1b1e28,
    roughness: 0.86,
    metalness: 0.04,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: 0x171b24,
    roughness: 0.28,
    metalness: 0.86,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xe6b64c,
    roughness: 0.18,
    metalness: 0.94,
  });
  const spineBlackSteelMat = new THREE.MeshStandardMaterial({
    color: 0x111520,
    roughness: 0.36,
    metalness: 0.78,
  });
  const razorEdgeMat = new THREE.MeshPhysicalMaterial({
    color: 0xeef5ff,
    roughness: 0.09,
    metalness: 0.96,
    clearcoat: 0.85,
    clearcoatRoughness: 0.08,
  });
  const reiatsuMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  disposables.push(
    tsukaMat,
    gunmetalMat,
    goldTrimMat,
    spineBlackSteelMat,
    razorEdgeMat,
    reiatsuMat,
  );

  // 1. Wrapped Tsuka (two-handed katana hilt: 30 cm long, oval cross-section)
  const tsukaGeo = new THREE.CylinderGeometry(0.0155, 0.0145, 0.30, 16);
  tsukaGeo.rotateX(Math.PI / 2);
  tsukaGeo.scale(0.76, 1.18, 1.0);
  disposables.push(tsukaGeo);
  const tsuka = new THREE.Mesh(tsukaGeo, tsukaMat);
  tsuka.position.set(0, 0, -0.075);
  tsuka.castShadow = true;
  group.add(tsuka);

  // 2. Forged Kashira (pommel end-cap) + 3. Signature Bankai broken chain tail
  const kashiraGeo = new THREE.CylinderGeometry(0.016, 0.013, 0.028, 14);
  kashiraGeo.rotateX(Math.PI / 2);
  kashiraGeo.scale(0.8, 1.22, 1.0);
  const chainLinkGeo = new THREE.TorusGeometry(0.014, 0.0036, 8, 16);
  disposables.push(kashiraGeo, chainLinkGeo);

  const kashira = new THREE.Mesh(kashiraGeo, gunmetalMat);
  kashira.position.set(0, 0, -0.232);
  group.add(kashira);

  for (let i = 0; i < 4; i++) {
    const link = new THREE.Mesh(chainLinkGeo, gunmetalMat);
    link.position.set(0, -i * 0.004, -0.255 - i * 0.021);
    link.rotation.y = i % 2 === 0 ? 0 : Math.PI / 2;
    link.rotation.x = 0.22;
    group.add(link);
  }

  // 4. Fuchi collar + gold ring accent at top of hilt
  const fuchiGeo = new THREE.CylinderGeometry(0.0175, 0.0165, 0.022, 16);
  fuchiGeo.rotateX(Math.PI / 2);
  fuchiGeo.scale(0.82, 1.24, 1.0);
  disposables.push(fuchiGeo);
  const fuchi = new THREE.Mesh(fuchiGeo, gunmetalMat);
  fuchi.position.set(0, 0, 0.072);
  group.add(fuchi);

  // 5. Ornate Soul Reaper Tsuba (beveled star-cross guard via ExtrudeGeometry)
  const tsubaShape = new THREE.Shape();
  const outerR = 0.056;
  const innerR = 0.032;
  const spikes = 4;
  for (let i = 0; i < spikes * 2; i++) {
    const angle = (i * Math.PI) / spikes + Math.PI / 4;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) tsubaShape.moveTo(x, y);
    else tsubaShape.lineTo(x, y);
  }
  tsubaShape.closePath();

  const tsubaGeo = new THREE.ExtrudeGeometry(tsubaShape, {
    depth: 0.009,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.0025,
    bevelSegments: 2,
  });
  tsubaGeo.center();
  disposables.push(tsubaGeo);
  const tsuba = new THREE.Mesh(tsubaGeo, gunmetalMat);
  tsuba.position.set(0, 0, 0.09);
  tsuba.castShadow = true;
  group.add(tsuba);

  // Gold decorative inner ring on tsuba
  const tsubaRingGeo = new THREE.TorusGeometry(0.027, 0.003, 8, 20);
  disposables.push(tsubaRingGeo);
  const tsubaRing = new THREE.Mesh(tsubaRingGeo, goldTrimMat);
  tsubaRing.position.set(0, 0, 0.095);
  group.add(tsubaRing);

  // 6. Brushed-gold Habaki (tapered blade collar)
  const habakiGeo = new THREE.CylinderGeometry(0.015, 0.018, 0.034, 6);
  habakiGeo.rotateX(Math.PI / 2);
  habakiGeo.scale(0.55, 1.32, 1.0);
  disposables.push(habakiGeo);
  const habaki = new THREE.Mesh(habakiGeo, goldTrimMat);
  habaki.position.set(0, 0, 0.112);
  group.add(habaki);

  // 7 & 8. Curved Zanpakuto Katana Blade (custom sculpted diamond-profile BufferGeometry with authentic sori!)
  //    - Length: 0.96m (z = 0.125 .. 1.085), subtle upward back-curve (+Y sori up to 0.038m)
  //    - Black steel spine (mune) on +Y half, mirror-honed silver edge (ha) on -Y half, razor Kissaki tip!
  const segs = 18;
  const zStart = 0.125;
  const bladeLen = 0.96;

  const buildBladeHalf = (isEdgeHalf: boolean): THREE.BufferGeometry => {
    const verts: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const z = zStart + t * bladeLen;
      // Subtle katana sori curvature arching gently toward +Y
      const soriY = t * t * 0.042;
      // Width & thickness taper gracefully into a sharp Kissaki point past t > 0.86
      const tipFactor = t > 0.86 ? 1 - ((t - 0.86) / 0.14) ** 1.45 : 1;
      const halfW = (0.0195 - t * 0.004) * Math.max(0.02, tipFactor);
      const halfThick = (0.0044 - t * 0.0014) * Math.max(0.05, tipFactor);

      if (isEdgeHalf) {
        // Shinogi ridge (+X/-X) down to razor cutting edge (ha at -halfW)
        verts.push(
          halfThick, soriY, z,
          -halfThick, soriY, z,
          0, soriY - halfW, z,
        );
      } else {
        // Black anodized spine (mune at +halfW) down to shinogi ridge (+X/-X)
        verts.push(
          0, soriY + halfW * 0.72, z,
          halfThick, soriY, z,
          -halfThick, soriY, z,
        );
      }
    }

    for (let i = 0; i < segs; i++) {
      const a = i * 3;
      const b = (i + 1) * 3;
      if (isEdgeHalf) {
        // Right bevel face (0 -> 2)
        indices.push(a + 0, a + 2, b + 0, a + 2, b + 2, b + 0);
        // Left bevel face (1 -> 2)
        indices.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
      } else {
        // Right spine face (0 -> 1)
        indices.push(a + 0, a + 1, b + 0, a + 1, b + 1, b + 0);
        // Left spine face (0 -> 2)
        indices.push(a + 0, b + 0, a + 2, a + 2, b + 0, b + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  };

  const spineGeo = buildBladeHalf(false);
  const edgeGeo = buildBladeHalf(true);
  disposables.push(spineGeo, edgeGeo);

  const spineMesh = new THREE.Mesh(spineGeo, spineBlackSteelMat);
  spineMesh.castShadow = true;
  group.add(spineMesh);

  const edgeMesh = new THREE.Mesh(edgeGeo, razorEdgeMat);
  edgeMesh.castShadow = true;
  group.add(edgeMesh);

  // 9. Slim Reiatsu spiritual-pressure edge gleam along the ha cutting edge
  const auraPoints: THREE.Vector3[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const z = zStart + 0.04 + t * (bladeLen - 0.05);
    const soriY = t * t * 0.042;
    const tipFactor = t > 0.86 ? 1 - ((t - 0.86) / 0.14) ** 1.45 : 1;
    const halfW = (0.0205 - t * 0.004) * Math.max(0.05, tipFactor);
    auraPoints.push(new THREE.Vector3(0, soriY - halfW, z));
  }
  const auraCurve = new THREE.CatmullRomCurve3(auraPoints);
  const auraGeo = new THREE.TubeGeometry(auraCurve, 20, 0.0024, 6, false);
  disposables.push(auraGeo);
  const auraEdgeMesh = new THREE.Mesh(auraGeo, reiatsuMat);
  group.add(auraEdgeMesh);

  // Invisible markers for wide blade-arc Getsuga ribbon trail & contact spark position
  const tipMarker = new THREE.Object3D();
  tipMarker.position.set(0, 0.036, zStart + bladeLen);
  group.add(tipMarker);

  const midMarker = new THREE.Object3D();
  midMarker.position.set(0, 0.004, zStart + bladeLen * 0.24);
  group.add(midMarker);

  return { group, tipMarker, midMarker, reiatsuMat };
}

interface QuincyReishiBowBuild {
  group: THREE.Group;
  haloRing: THREE.Group;
  topTipLocal: THREE.Vector3;
  bottomTipLocal: THREE.Vector3;
  releaseOriginMarker: THREE.Object3D;
  stringUpper: THREE.Mesh;
  stringLower: THREE.Mesh;
  nockedArrowGroup: THREE.Group;
  shieldGroup: THREE.Group;
  shieldFaceMat: THREE.MeshBasicMaterial;
  shieldRimMat: THREE.MeshBasicMaterial;
  coreMat: THREE.MeshStandardMaterial;
  auraMat: THREE.MeshBasicMaterial;
  stringMat: THREE.MeshBasicMaterial;
  haloMat: THREE.MeshBasicMaterial;
}

/**
 * Builds a composite 10-part Bleach Quincy Reishi Spirit Bow ("Ginrei Kojaku / Heilig Bogen")
 * aligned in local firing space:
 *  - Bow hand grips origin (0, 0, 0)
 *  - Fires forward along local +Z
 *  - Upper/lower recurve energy limbs arch cleanly along +Y / -Y sweeping back into -Z
 *  - Dynamic 2-segment glowing energy bowstring stretches from top/bottom tips to draw hand!
 */
function buildQuincyReishiBow(disposables: Array<{ dispose: () => void }>): QuincyReishiBowBuild {
  const group = new THREE.Group();
  group.name = 'QuincyReishiBow';

  const silverMetalMat = new THREE.MeshStandardMaterial({
    color: 0xe6f0ff,
    roughness: 0.16,
    metalness: 0.92,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xb8f2ff,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.85,
    roughness: 0.12,
    metalness: 0.25,
  });
  const auraMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const stringMat = new THREE.MeshBasicMaterial({
    color: 0xe0f8ff,
    transparent: true,
    opacity: 0.94,
    depthWrite: false,
  });
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  disposables.push(silverMetalMat, coreMat, auraMat, stringMat, haloMat);

  // 1. Sculpted Quincy Silver Cross Grip Riser (beveled 4-point star emblem)
  const crossShape = new THREE.Shape();
  const rOut = 0.068;
  const rIn = 0.022;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const r = i % 2 === 0 ? rOut : rIn;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) crossShape.moveTo(x, y);
    else crossShape.lineTo(x, y);
  }
  crossShape.closePath();
  const crossGeo = new THREE.ExtrudeGeometry(crossShape, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 2,
  });
  crossGeo.center();
  disposables.push(crossGeo);
  const crossCore = new THREE.Mesh(crossGeo, silverMetalMat);
  crossCore.position.set(0, 0, 0.022);
  crossCore.rotation.y = Math.PI / 2;
  group.add(crossCore);

  // 2. Brushed silver gauntlet emitter cuff around hand grip
  const gripCuffGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.14, 14);
  disposables.push(gripCuffGeo);
  const gripCuff = new THREE.Mesh(gripCuffGeo, silverMetalMat);
  group.add(gripCuff);

  // 3 & 4. Upper & Lower Curved Reishi Recurve Limbs (inner bright core + outer translucent aura sheath)
  const topTipLocal = new THREE.Vector3(0, 0.66, -0.18);
  const bottomTipLocal = new THREE.Vector3(0, -0.66, -0.18);

  const buildLimbCurve = (signY: 1 | -1) =>
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, signY * 0.055, 0.025),
      new THREE.Vector3(0, signY * 0.24, 0.115),
      new THREE.Vector3(0, signY * 0.48, 0.03),
      new THREE.Vector3(0, signY * 0.66, -0.18),
    ]);

  const upperCurve = buildLimbCurve(1);
  const lowerCurve = buildLimbCurve(-1);

  const upperCoreGeo = new THREE.TubeGeometry(upperCurve, 26, 0.0135, 10, false);
  const lowerCoreGeo = new THREE.TubeGeometry(lowerCurve, 26, 0.0135, 10, false);
  const upperAuraGeo = new THREE.TubeGeometry(upperCurve, 24, 0.029, 10, false);
  const lowerAuraGeo = new THREE.TubeGeometry(lowerCurve, 24, 0.029, 10, false);
  disposables.push(upperCoreGeo, lowerCoreGeo, upperAuraGeo, lowerAuraGeo);

  group.add(new THREE.Mesh(upperCoreGeo, coreMat));
  group.add(new THREE.Mesh(lowerCoreGeo, coreMat));
  group.add(new THREE.Mesh(upperAuraGeo, auraMat));
  group.add(new THREE.Mesh(lowerAuraGeo, auraMat));

  // 5 & 6. Angular Anime Spirit Wing-Fin Spurs along upper & lower limbs
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(0.11, 0.06);
  finShape.lineTo(0.05, 0.24);
  finShape.lineTo(-0.01, 0.18);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.006,
    bevelEnabled: true,
    bevelThickness: 0.002,
    bevelSize: 0.002,
    bevelSegments: 1,
  });
  finGeo.center();
  disposables.push(finGeo);

  const upperFin = new THREE.Mesh(finGeo, coreMat);
  upperFin.position.set(0, 0.36, 0.125);
  upperFin.rotation.y = Math.PI / 2;
  group.add(upperFin);

  const lowerFin = new THREE.Mesh(finGeo, coreMat);
  lowerFin.position.set(0, -0.36, 0.125);
  lowerFin.rotation.y = Math.PI / 2;
  lowerFin.scale.y = -1;
  group.add(lowerFin);

  // 7. Crystalline Reishi Tip Nodes at upper & lower string nocks
  const tipNodeGeo = new THREE.OctahedronGeometry(0.026, 0);
  disposables.push(tipNodeGeo);
  const topNode = new THREE.Mesh(tipNodeGeo, coreMat);
  topNode.position.copy(topTipLocal);
  group.add(topNode);
  const botNode = new THREE.Mesh(tipNodeGeo, coreMat);
  botNode.position.copy(bottomTipLocal);
  group.add(botNode);

  // 8. Spinning Sacred Quincy Pentacle Halo Ring hovering ahead of the bow riser!
  const haloRing = new THREE.Group();
  haloRing.position.set(0, 0, 0.14);
  const outerHaloGeo = new THREE.TorusGeometry(0.145, 0.0045, 8, 36);
  const innerHaloGeo = new THREE.TorusGeometry(0.095, 0.0032, 8, 28);
  const spokeGeo = new THREE.BoxGeometry(0.28, 0.0045, 0.003);
  disposables.push(outerHaloGeo, innerHaloGeo, spokeGeo);
  haloRing.add(new THREE.Mesh(outerHaloGeo, haloMat));
  haloRing.add(new THREE.Mesh(innerHaloGeo, stringMat));
  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Mesh(spokeGeo, haloMat);
    spoke.rotation.z = (i * Math.PI) / 4;
    haloRing.add(spoke);
  }
  group.add(haloRing);

  // 9. Dynamic 2-Segment Glowing Energy Bowstring (scaled & oriented each frame between tips and draw hand!)
  const unitStringGeo = new THREE.CylinderGeometry(0.0038, 0.0038, 1.0, 6);
  disposables.push(unitStringGeo);
  const stringUpper = new THREE.Mesh(unitStringGeo, stringMat);
  const stringLower = new THREE.Mesh(unitStringGeo, stringMat);
  group.add(stringUpper);
  group.add(stringLower);

  // 10. Nocked Glowing Heilig Pfeil Spirit Arrow (visible while drawing, flashes & vanishes on release)
  const nockedArrowGroup = new THREE.Group();
  const shaftGeo = new THREE.CylinderGeometry(0.0065, 0.0045, 0.92, 8);
  shaftGeo.rotateX(Math.PI / 2);
  const shaftAuraGeo = new THREE.CylinderGeometry(0.015, 0.010, 0.94, 8);
  shaftAuraGeo.rotateX(Math.PI / 2);
  const headGeo = new THREE.ConeGeometry(0.032, 0.13, 4);
  headGeo.rotateX(Math.PI / 2);
  const fletchGeo = new THREE.BoxGeometry(0.068, 0.004, 0.12);
  disposables.push(shaftGeo, shaftAuraGeo, headGeo, fletchGeo);

  const arrowShaft = new THREE.Mesh(shaftGeo, stringMat);
  arrowShaft.position.z = 0.22;
  const arrowAura = new THREE.Mesh(shaftAuraGeo, auraMat);
  arrowAura.position.z = 0.22;
  const arrowHead = new THREE.Mesh(headGeo, coreMat);
  arrowHead.position.z = 0.72;
  const fletchH = new THREE.Mesh(fletchGeo, coreMat);
  fletchH.position.z = -0.18;
  const fletchV = new THREE.Mesh(fletchGeo, coreMat);
  fletchV.position.z = -0.18;
  fletchV.rotation.z = Math.PI / 2;

  nockedArrowGroup.add(arrowShaft, arrowAura, arrowHead, fletchH, fletchV);
  nockedArrowGroup.visible = false;
  group.add(nockedArrowGroup);

  const releaseOriginMarker = new THREE.Object3D();
  releaseOriginMarker.position.set(0, 0, 0.34);
  group.add(releaseOriginMarker);

  // 11. Quincy Blut Vene / Reishi Barrier Hex-Shield (flares across the bow limbs during defensive melee parries!)
  const shieldGroup = new THREE.Group();
  shieldGroup.position.set(0, 0, 0.16);
  shieldGroup.visible = false;

  const shieldFaceMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.32,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const shieldRimMat = new THREE.MeshBasicMaterial({
    color: 0xe0f8ff,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const hexFaceGeo = new THREE.CircleGeometry(0.46, 6);
  const hexRimGeo = new THREE.RingGeometry(0.42, 0.48, 6);
  const hexInnerGeo = new THREE.RingGeometry(0.22, 0.25, 6);
  const shieldBarGeo = new THREE.BoxGeometry(0.86, 0.018, 0.012);
  disposables.push(shieldFaceMat, shieldRimMat, hexFaceGeo, hexRimGeo, hexInnerGeo, shieldBarGeo);

  const hexFace = new THREE.Mesh(hexFaceGeo, shieldFaceMat);
  const hexRim = new THREE.Mesh(hexRimGeo, shieldRimMat);
  const hexInner = new THREE.Mesh(hexInnerGeo, shieldRimMat);
  const crossV = new THREE.Mesh(shieldBarGeo, shieldRimMat);
  crossV.rotation.z = Math.PI / 2;
  const crossH = new THREE.Mesh(shieldBarGeo, shieldRimMat);
  crossH.scale.x = 0.72;
  shieldGroup.add(hexFace, hexRim, hexInner, crossV, crossH);
  group.add(shieldGroup);

  return {
    group,
    haloRing,
    topTipLocal,
    bottomTipLocal,
    releaseOriginMarker,
    stringUpper,
    stringLower,
    nockedArrowGroup,
    shieldGroup,
    shieldFaceMat,
    shieldRimMat,
    coreMat,
    auraMat,
    stringMat,
    haloMat,
  };
}

interface ShonenPistolBuild {
  group: THREE.Group;
  slideGroup: THREE.Group;
  muzzleFlashGroup: THREE.Group;
  muzzleMarker: THREE.Object3D;
  coreMat: THREE.MeshStandardMaterial;
  flashMat: THREE.MeshBasicMaterial;
  ringMat: THREE.MeshBasicMaterial;
}

/**
 * Builds a composite 9-part Shonen Dual Gunslinger Hand-Cannon (Devil May Cry Ebony & Ivory /
 * Coyote Starrk Los Lobos style) aligned in local grip space:
 *  - Hand grips origin (0, 0, 0)
 *  - Barrel points straight along local +Z (+0.00m .. +0.34m)
 *  - Animated upper slide kicks back along -Z with a blazing 3D muzzle-flash star on every shot!
 */
function buildShonenPistol(
  variant: 'silver' | 'ebony',
  disposables: Array<{ dispose: () => void }>,
): ShonenPistolBuild {
  const group = new THREE.Group();
  group.name = variant === 'silver' ? 'SilverWolfPistol' : 'EbonyFangPistol';

  const isSilver = variant === 'silver';

  const slideMat = new THREE.MeshPhysicalMaterial({
    color: isSilver ? 0xe8eef8 : 0x181c26,
    roughness: isSilver ? 0.16 : 0.28,
    metalness: 0.94,
    clearcoat: 0.65,
    clearcoatRoughness: 0.14,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: isSilver ? 0x2a3242 : 0x0e1118,
    roughness: 0.44,
    metalness: 0.72,
  });
  const gripMat = new THREE.MeshStandardMaterial({
    color: isSilver ? 0x1c2230 : 0x2b1d17,
    roughness: 0.82,
    metalness: 0.08,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: isSilver ? 0x38bdf8 : 0xf59e0b,
    roughness: 0.22,
    metalness: 0.9,
  });
  const coreMat = new THREE.MeshStandardMaterial({
    color: isSilver ? 0x7dd3fc : 0xfb7185,
    emissive: isSilver ? 0x0ea5e9 : 0xf43f5e,
    emissiveIntensity: 1.6,
    roughness: 0.18,
    metalness: 0.3,
  });
  const flashMat = new THREE.MeshBasicMaterial({
    color: isSilver ? 0xe0f8ff : 0xfff3c4,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const ringMat = new THREE.MeshBasicMaterial({
    color: isSilver ? 0x38bdf8 : 0xf97316,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  disposables.push(slideMat, frameMat, gripMat, trimMat, coreMat, flashMat, ringMat);

  // 1. Ergonomic angled tactical pistol grip nestled inside fist palm
  const gripGeo = new THREE.BoxGeometry(0.032, 0.118, 0.048);
  disposables.push(gripGeo);
  const grip = new THREE.Mesh(gripGeo, gripMat);
  grip.position.set(0, -0.016, -0.012);
  grip.rotation.x = 0.24;
  grip.castShadow = true;
  group.add(grip);

  // 2. Flared metallic magazine baseplate + silver/gold grip inlay medallion
  const magGeo = new THREE.BoxGeometry(0.038, 0.018, 0.056);
  const inlayGeo = new THREE.BoxGeometry(0.035, 0.052, 0.022);
  disposables.push(magGeo, inlayGeo);
  const magBase = new THREE.Mesh(magGeo, trimMat);
  magBase.position.set(0, -0.074, -0.028);
  magBase.rotation.x = 0.24;
  group.add(magBase);
  const inlay = new THREE.Mesh(inlayGeo, trimMat);
  inlay.position.set(0, -0.018, -0.012);
  inlay.rotation.x = 0.24;
  group.add(inlay);

  // 3. Lower receiver rail & dust cover
  const lowerGeo = new THREE.BoxGeometry(0.034, 0.032, 0.275);
  disposables.push(lowerGeo);
  const lowerFrame = new THREE.Mesh(lowerGeo, frameMat);
  lowerFrame.position.set(0, 0.044, 0.092);
  lowerFrame.castShadow = true;
  group.add(lowerFrame);

  // 4. Trigger guard frame loop
  const guardBottomGeo = new THREE.BoxGeometry(0.014, 0.008, 0.068);
  const guardFrontGeo = new THREE.BoxGeometry(0.014, 0.038, 0.008);
  disposables.push(guardBottomGeo, guardFrontGeo);
  const guardBottom = new THREE.Mesh(guardBottomGeo, frameMat);
  guardBottom.position.set(0, 0.008, 0.044);
  group.add(guardBottom);
  const guardFront = new THREE.Mesh(guardFrontGeo, frameMat);
  guardFront.position.set(0, 0.026, 0.075);
  group.add(guardFront);

  // 5. Animated Recoil Upper Slide Group (kicks backward along -Z on every shot!)
  const slideGroup = new THREE.Group();
  const slideGeo = new THREE.BoxGeometry(0.038, 0.040, 0.265);
  const topRailGeo = new THREE.BoxGeometry(0.024, 0.010, 0.255);
  const energyStripGeo = new THREE.BoxGeometry(0.041, 0.010, 0.195);
  const rearSightGeo = new THREE.BoxGeometry(0.030, 0.014, 0.014);
  disposables.push(slideGeo, topRailGeo, energyStripGeo, rearSightGeo);

  const slideMesh = new THREE.Mesh(slideGeo, slideMat);
  slideMesh.position.set(0, 0.076, 0.078);
  slideMesh.castShadow = true;
  slideGroup.add(slideMesh);

  const topRail = new THREE.Mesh(topRailGeo, trimMat);
  topRail.position.set(0, 0.098, 0.078);
  slideGroup.add(topRail);

  // 6. Glowing Shonen Spirit-Energy Chamber Strips along both sides of the slide
  const energyStrip = new THREE.Mesh(energyStripGeo, coreMat);
  energyStrip.position.set(0, 0.078, 0.092);
  slideGroup.add(energyStrip);

  const rearSight = new THREE.Mesh(rearSightGeo, trimMat);
  rearSight.position.set(0, 0.104, -0.044);
  slideGroup.add(rearSight);
  group.add(slideGroup);

  // 7. Extended Ported Anime Compensator & Barrel Tip
  const compGeo = new THREE.BoxGeometry(0.036, 0.056, 0.072);
  const barrelGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.08, 12);
  barrelGeo.rotateX(Math.PI / 2);
  const muzzleRingGeo = new THREE.TorusGeometry(0.018, 0.004, 8, 16);
  disposables.push(compGeo, barrelGeo, muzzleRingGeo);

  const comp = new THREE.Mesh(compGeo, trimMat);
  comp.position.set(0, 0.068, 0.244);
  comp.castShadow = true;
  group.add(comp);

  const barrel = new THREE.Mesh(barrelGeo, frameMat);
  barrel.position.set(0, 0.076, 0.275);
  group.add(barrel);

  const muzzleRing = new THREE.Mesh(muzzleRingGeo, coreMat);
  muzzleRing.position.set(0, 0.076, 0.312);
  group.add(muzzleRing);

  // 8. Blazing 3D Muzzle Flash Star + Shock Ring at Barrel Tip
  const muzzleFlashGroup = new THREE.Group();
  muzzleFlashGroup.position.set(0, 0.076, 0.335);
  muzzleFlashGroup.visible = false;

  const flashConeGeo = new THREE.ConeGeometry(0.048, 0.22, 6);
  flashConeGeo.rotateX(Math.PI / 2);
  const flashStarGeo = new THREE.BoxGeometry(0.24, 0.032, 0.025);
  const flashRingGeo = new THREE.RingGeometry(0.045, 0.098, 22);
  disposables.push(flashConeGeo, flashStarGeo, flashRingGeo);

  const fCone = new THREE.Mesh(flashConeGeo, flashMat);
  fCone.position.z = 0.08;
  const fBar1 = new THREE.Mesh(flashStarGeo, flashMat);
  const fBar2 = new THREE.Mesh(flashStarGeo, flashMat);
  fBar2.rotation.z = Math.PI / 2;
  const fBar3 = new THREE.Mesh(flashStarGeo, ringMat);
  fBar3.rotation.z = Math.PI / 4;
  fBar3.scale.setScalar(0.82);
  const fBar4 = new THREE.Mesh(flashStarGeo, ringMat);
  fBar4.rotation.z = -Math.PI / 4;
  fBar4.scale.setScalar(0.82);
  const fRing = new THREE.Mesh(flashRingGeo, ringMat);
  fRing.position.z = 0.03;

  muzzleFlashGroup.add(fCone, fBar1, fBar2, fBar3, fBar4, fRing);
  group.add(muzzleFlashGroup);

  // 9. World-space muzzle spawn marker for high-velocity tracer bolts
  const muzzleMarker = new THREE.Object3D();
  muzzleMarker.position.set(0, 0.076, 0.325);
  group.add(muzzleMarker);

  return {
    group,
    slideGroup,
    muzzleFlashGroup,
    muzzleMarker,
    coreMat,
    flashMat,
    ringMat,
  };
}

/**
 * Builds an upgraded, anatomically sculpted 1.75 m DBZ Budokai Shonen Martial Artist
 * directly on the 22-bone Mixamo Humanoid body hierarchy (rooted at Hips, NO Ball bone):
 *  - Smooth LatheGeometry muscular arms, V-tapered gi torso, bloused martial-arts trousers & contoured boots
 *  - Overlapping martial-arts V-lapels, obi belt with draped sash, and woven gi fabric micro-texture
 *  - Sculpted athletic mannequin head with directional brow visor for zero-clutter motion clarity
 *  - Optional 9-part procedural Bleach Zanpakuto katana mounted cleanly in the dominant sword hand
 *  - Dynamic glowing ribbon energy smear trail (limb smear or full-blade Getsuga slash crescent!)
 */
export function buildShonenFighterRig(theme: 'hero' | 'rival' | 'ghost' = 'hero'): FighterRigInstance {
  const isRival = theme === 'rival';
  const isGhost = theme === 'ghost';
  const root = new THREE.Group();
  root.name = isGhost ? 'ShonenGhostAfterimageRig' : isRival ? 'ShonenRivalRig' : 'ShonenFighterRig';

  const disposables: Array<{ dispose: () => void }> = [];

  const bones = {} as Record<BoneName, THREE.Group>;
  for (const def of COMBAT_BONE_DEFS) {
    const g = new THREE.Group();
    g.name = `mixamorig:${def.name}`;
    g.rotation.order = 'XYZ';
    g.position.set(def.offset[0], def.offset[1], def.offset[2]);
    bones[def.name] = g;
  }

  for (const def of COMBAT_BONE_DEFS) {
    if (def.parent === null) {
      root.add(bones[def.name]);
    } else {
      bones[def.parent].add(bones[def.name]);
    }
  }

  // --- Rich Stylized Martial-Arts PBR Materials (Hero Orange/Navy vs Rival Obsidian/Crimson) ---
  const orangeFabricTex = isGhost
    ? null
    : isRival
      ? createGiFabricTexture('#1e2235', '#0d101c')
      : createGiFabricTexture('#ef5f1a', '#9c2d06');
  const navyFabricTex = isGhost
    ? null
    : isRival
      ? createGiFabricTexture('#3b1224', '#1a0610')
      : createGiFabricTexture('#172546', '#0a1022');
  const crestTex = isGhost ? null : createMartialCrestTexture();
  if (orangeFabricTex) disposables.push(orangeFabricTex);
  if (navyFabricTex) disposables.push(navyFabricTex);
  if (crestTex) disposables.push(crestTex);

  const giOrangeMat = new THREE.MeshStandardMaterial({
    map: orangeFabricTex,
    color: 0xffffff,
    roughness: isRival ? 0.68 : 0.78,
    metalness: isRival ? 0.14 : 0.03,
  });
  const giLapelMat = new THREE.MeshStandardMaterial({
    map: orangeFabricTex,
    color: isRival ? 0xe11d48 : 0xff7b36,
    roughness: 0.7,
    metalness: isRival ? 0.16 : 0.03,
  });
  const giDarkNavyMat = new THREE.MeshStandardMaterial({
    map: navyFabricTex,
    color: 0xffffff,
    roughness: 0.64,
    metalness: 0.1,
  });
  const crimsonAccentMat = new THREE.MeshStandardMaterial({
    color: isRival ? 0xf43f5e : 0xd13228,
    roughness: 0.48,
    metalness: 0.16,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: isRival ? 0xc084fc : 0xf6bc42,
    roughness: 0.3,
    metalness: 0.64,
  });
  const crestMat = new THREE.MeshStandardMaterial({
    map: crestTex,
    roughness: 0.52,
    metalness: 0.05,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: isRival ? 0xe0b191 : 0xecba92,
    roughness: 0.48,
    metalness: 0.02,
  });
  const shadowSkinMat = new THREE.MeshStandardMaterial({
    color: isRival ? 0xc99674 : 0xdca57c,
    roughness: 0.52,
    metalness: 0.02,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: isRival ? 0x161724 : 0x262e42,
    roughness: 0.42,
    metalness: 0.22,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: isRival ? 0x2b0a18 : 0x101726,
    emissive: isRival ? 0xe11d48 : 0x000000,
    emissiveIntensity: isRival ? 0.55 : 0,
    roughness: 0.2,
    metalness: 0.56,
  });
  const bootSoleMat = new THREE.MeshStandardMaterial({
    color: 0x191e29,
    roughness: 0.88,
    metalness: 0.06,
  });

  disposables.push(
    giOrangeMat,
    giLapelMat,
    giDarkNavyMat,
    crimsonAccentMat,
    goldTrimMat,
    crestMat,
    skinMat,
    shadowSkinMat,
    headMat,
    visorMat,
    bootSoleMat,
  );

  // ============================================================================
  // 1. SCULPTED HIPS, FLARED GI WAIST SKIRT & MULTI-FOLD OBI BELT
  // ============================================================================
  const pelvisSkirtGeo = createLatheProfile(
    [
      [0.145, -0.115],
      [0.168, -0.06],
      [0.162, 0.015],
      [0.146, 0.085],
    ],
    22,
    1.08,
    0.84,
  );
  disposables.push(pelvisSkirtGeo);
  const pelvisSkirt = new THREE.Mesh(pelvisSkirtGeo, giOrangeMat);
  pelvisSkirt.castShadow = true;
  pelvisSkirt.receiveShadow = true;
  bones.Hips.add(pelvisSkirt);

  // Sculpted thick wrapped navy obi belt
  const obiGeo = createLatheProfile(
    [
      [0.152, 0.042],
      [0.162, 0.064],
      [0.163, 0.098],
      [0.150, 0.118],
    ],
    24,
    1.08,
    0.84,
  );
  disposables.push(obiGeo);
  const obiBelt = new THREE.Mesh(obiGeo, giDarkNavyMat);
  obiBelt.castShadow = true;
  bones.Hips.add(obiBelt);

  // Obi top/bottom accent piping
  const obiKnotGeo = new THREE.SphereGeometry(0.036, 14, 12);
  const sashTailGeo = createLatheProfile(
    [
      [0.022, -0.24],
      [0.026, -0.14],
      [0.022, -0.04],
      [0.016, 0.0],
    ],
    10,
    1.15,
    0.34,
  );
  disposables.push(obiKnotGeo, sashTailGeo);

  const obiKnot = new THREE.Mesh(obiKnotGeo, giDarkNavyMat);
  obiKnot.scale.set(1.25, 0.88, 0.85);
  obiKnot.position.set(0.048, 0.082, 0.138);
  obiKnot.castShadow = true;
  bones.Hips.add(obiKnot);

  const sashLeft = new THREE.Mesh(sashTailGeo, giDarkNavyMat);
  sashLeft.position.set(0.068, 0.072, 0.144);
  sashLeft.rotation.set(0.14, 0.1, 0.24);
  sashLeft.castShadow = true;
  bones.Hips.add(sashLeft);

  const sashRight = new THREE.Mesh(sashTailGeo, giDarkNavyMat);
  sashRight.position.set(0.022, 0.072, 0.144);
  sashRight.rotation.set(0.12, -0.08, -0.18);
  sashRight.scale.set(0.92, 0.84, 0.92);
  sashRight.castShadow = true;
  bones.Hips.add(sashRight);

  // ============================================================================
  // 2. V-TAPERED ATHLETIC TORSO, OVERLAPPING GI LAPELS & MARTIAL CRESTS
  // ============================================================================
  const lowerTorsoGeo = createLatheProfile(
    [
      [0.142, -0.02],
      [0.136, 0.055],
      [0.152, 0.145],
    ],
    22,
    1.08,
    0.80,
  );
  const midTorsoGeo = createLatheProfile(
    [
      [0.148, -0.02],
      [0.168, 0.065],
      [0.186, 0.165],
    ],
    22,
    1.12,
    0.78,
  );
  const upperChestGeo = createLatheProfile(
    [
      [0.178, -0.02],
      [0.194, 0.055],
      [0.188, 0.125],
      [0.145, 0.16],
    ],
    24,
    1.16,
    0.77,
  );
  disposables.push(lowerTorsoGeo, midTorsoGeo, upperChestGeo);

  const lowerTorso = new THREE.Mesh(lowerTorsoGeo, giOrangeMat);
  lowerTorso.castShadow = true;
  bones.Spine.add(lowerTorso);

  const midTorso = new THREE.Mesh(midTorsoGeo, giOrangeMat);
  midTorso.castShadow = true;
  bones.Spine1.add(midTorso);

  const upperChest = new THREE.Mesh(upperChestGeo, giOrangeMat);
  upperChest.castShadow = true;
  bones.Spine2.add(upperChest);

  // Deep navy athletic compression undershirt visible in the chest V-neck & upper collar
  const underShirtGeo = createLatheProfile(
    [
      [0.092, 0.015],
      [0.118, 0.095],
      [0.105, 0.155],
      [0.062, 0.168],
    ],
    20,
    1.12,
    0.72,
  );
  disposables.push(underShirtGeo);
  const underShirt = new THREE.Mesh(underShirtGeo, giDarkNavyMat);
  underShirt.position.set(0, 0.005, 0.058);
  bones.Spine2.add(underShirt);

  // Overlapping raised martial-arts gi V-lapel strips crossing diagonally down the chest
  const lapelGeo = new THREE.BoxGeometry(0.052, 0.25, 0.026);
  disposables.push(lapelGeo);
  const leftLapel = new THREE.Mesh(lapelGeo, giLapelMat);
  leftLapel.position.set(0.058, 0.068, 0.135);
  leftLapel.rotation.set(-0.08, 0.24, 0.42);
  leftLapel.castShadow = true;
  bones.Spine2.add(leftLapel);

  const rightLapel = new THREE.Mesh(lapelGeo, giLapelMat);
  rightLapel.position.set(-0.058, 0.068, 0.132);
  rightLapel.rotation.set(-0.08, -0.24, -0.42);
  rightLapel.castShadow = true;
  bones.Spine2.add(rightLapel);

  // Sculpted martial-arts kanji crests (front-left chest badge + large iconic back emblem)
  const frontCrestGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.008, 22);
  frontCrestGeo.rotateX(Math.PI / 2);
  const backCrestGeo = new THREE.CylinderGeometry(0.082, 0.082, 0.009, 26);
  backCrestGeo.rotateX(Math.PI / 2);
  disposables.push(frontCrestGeo, backCrestGeo);

  const frontCrest = new THREE.Mesh(frontCrestGeo, crestMat);
  frontCrest.position.set(0.105, 0.065, 0.134);
  frontCrest.rotation.y = 0.28;
  bones.Spine2.add(frontCrest);

  const backCrest = new THREE.Mesh(backCrestGeo, crestMat);
  backCrest.position.set(0, 0.055, -0.146);
  backCrest.rotation.y = Math.PI;
  bones.Spine2.add(backCrest);

  // ============================================================================
  // 3. CLEAN PRO-STUDIO ATHLETIC MANNEQUIN HEAD & DIRECTIONAL BROW VISOR
  //    (Zero visual clutter so body mechanics, spine twist & limb arcs read cleanly)
  // ============================================================================
  const neckGeo = createLatheProfile(
    [
      [0.070, -0.015],
      [0.055, 0.035],
      [0.049, 0.105],
    ],
    18,
    1.04,
    0.95,
  );
  disposables.push(neckGeo);
  const neckMesh = new THREE.Mesh(neckGeo, skinMat);
  neckMesh.castShadow = true;
  bones.Neck.add(neckMesh);

  // Smooth contoured athletic mannequin head & clean jawline silhouette
  const headProfileGeo = createLatheProfile(
    [
      [0.002, 0.004],
      [0.042, 0.018],
      [0.072, 0.054],
      [0.084, 0.104],
      [0.090, 0.152],
      [0.082, 0.190],
      [0.050, 0.214],
      [0.002, 0.222],
    ],
    26,
    0.91,
    1.03,
  );
  disposables.push(headProfileGeo);
  const headMesh = new THREE.Mesh(headProfileGeo, headMat);
  headMesh.position.set(0, 0.002, 0.005);
  headMesh.castShadow = true;
  bones.Head.add(headMesh);

  // Subtle curved front directional brow visor (+Z facing read without facial clutter)
  const visorGeo = new THREE.CylinderGeometry(
    0.088,
    0.086,
    0.034,
    24,
    1,
    true,
    -Math.PI * 0.34,
    Math.PI * 0.68,
  );
  const browTrimGeo = new THREE.CylinderGeometry(
    0.090,
    0.090,
    0.008,
    24,
    1,
    true,
    -Math.PI * 0.36,
    Math.PI * 0.72,
  );
  const headBandGeo = new THREE.TorusGeometry(0.088, 0.008, 10, 28);
  headBandGeo.rotateX(Math.PI / 2);
  const earCapGeo = new THREE.CylinderGeometry(0.020, 0.020, 0.012, 14);
  earCapGeo.rotateZ(Math.PI / 2);
  disposables.push(visorGeo, browTrimGeo, headBandGeo, earCapGeo);

  const frontVisor = new THREE.Mesh(visorGeo, visorMat);
  frontVisor.scale.set(0.92, 1.0, 1.06);
  frontVisor.position.set(0, 0.122, 0.006);
  bones.Head.add(frontVisor);

  const browTrim = new THREE.Mesh(browTrimGeo, goldTrimMat);
  browTrim.scale.set(0.92, 1.0, 1.06);
  browTrim.position.set(0, 0.141, 0.006);
  bones.Head.add(browTrim);

  // Clean martial-arts headband ring wrapping smoothly around temples
  const headBand = new THREE.Mesh(headBandGeo, crimsonAccentMat);
  headBand.scale.set(0.93, 1.0, 1.04);
  headBand.position.set(0, 0.152, 0.004);
  bones.Head.add(headBand);

  // Minimal sculpted ear caps for clean head-rotation orientation read
  for (const s of [-1, 1]) {
    const earCap = new THREE.Mesh(earCapGeo, visorMat);
    earCap.position.set(s * 0.080, 0.112, 0.002);
    bones.Head.add(earCap);
  }

  // ============================================================================
  // 4. SCULPTED MUSCULAR ARMS, GI SLEEVES & ARTICULATED 5-FINGER HANDS
  // ============================================================================
  const shoulderSleeveGeo = createLatheProfile(
    [
      [0.088, -0.055],
      [0.082, 0.0],
      [0.068, 0.065],
    ],
    16,
  );
  const underSleeveGeo = createLatheProfile(
    [
      [0.070, -0.072],
      [0.066, -0.01],
      [0.056, 0.045],
    ],
    16,
  );
  const deltoidGeo = new THREE.SphereGeometry(0.064, 16, 12);
  // Sculpted upper arm (deltoid insertion -> bicep/tricep swell -> clean elbow taper)
  const upperArmGeo = createLatheProfile(
    [
      [0.044, -0.28],
      [0.052, -0.22],
      [0.060, -0.145],
      [0.058, -0.075],
      [0.055, -0.015],
    ],
    18,
    0.94,
    1.06,
  );
  const elbowSphereGeo = new THREE.SphereGeometry(0.044, 14, 10);
  // Sculpted muscular forearm (thick brachioradialis below elbow -> sleek taper to wrist)
  const foreArmGeo = createLatheProfile(
    [
      [0.032, -0.25],
      [0.038, -0.185],
      [0.048, -0.10],
      [0.049, -0.045],
      [0.042, 0.0],
    ],
    18,
    0.96,
    1.04,
  );
  const wristGuardGeo = createLatheProfile(
    [
      [0.036, -0.242],
      [0.041, -0.195],
      [0.046, -0.148],
    ],
    18,
  );
  disposables.push(
    shoulderSleeveGeo,
    underSleeveGeo,
    deltoidGeo,
    upperArmGeo,
    elbowSphereGeo,
    foreArmGeo,
    wristGuardGeo,
  );

  const buildArmMeshes = (side: 'L' | 'R') => {
    const s = side === 'L' ? 1 : -1;
    const shName: BoneName = side === 'L' ? 'LeftShoulder' : 'RightShoulder';
    const armName: BoneName = side === 'L' ? 'LeftArm' : 'RightArm';
    const foreName: BoneName = side === 'L' ? 'LeftForeArm' : 'RightForeArm';
    const handName: BoneName = side === 'L' ? 'LeftHand' : 'RightHand';

    // Seamless clavicle shoulder cap + flared gi sleeve hugging the glenohumeral joint
    const sleeve = new THREE.Mesh(shoulderSleeveGeo, giOrangeMat);
    sleeve.position.set(s * 0.082, -0.004, 0);
    sleeve.rotation.z = s * 1.44;
    sleeve.scale.set(0.96, 0.92, 0.96);
    sleeve.castShadow = true;
    bones[shName].add(sleeve);

    // Compression undersleeve cuff rides cleanly on the upper arm so it follows strikes with zero gap!
    const underSleeve = new THREE.Mesh(underSleeveGeo, giDarkNavyMat);
    underSleeve.position.set(0, -0.015, 0);
    underSleeve.scale.set(1.02, 0.95, 1.02);
    bones[armName].add(underSleeve);

    // Seamless rounded deltoid cap + sculpted bicep/tricep upper arm
    const deltoid = new THREE.Mesh(deltoidGeo, skinMat);
    deltoid.scale.set(1.06, 1.12, 1.02);
    deltoid.position.set(0, -0.022, 0);
    deltoid.castShadow = true;
    bones[armName].add(deltoid);

    const upperArm = new THREE.Mesh(upperArmGeo, skinMat);
    upperArm.castShadow = true;
    bones[armName].add(upperArm);

    const elbowCap = new THREE.Mesh(elbowSphereGeo, skinMat);
    elbowCap.position.set(0, -0.28, 0);
    bones[armName].add(elbowCap);

    // Sculpted forearm + ribbed navy martial-arts wrist guard
    const foreArm = new THREE.Mesh(foreArmGeo, skinMat);
    foreArm.castShadow = true;
    bones[foreName].add(foreArm);

    const wristGuard = new THREE.Mesh(wristGuardGeo, giDarkNavyMat);
    wristGuard.castShadow = true;
    bones[foreName].add(wristGuard);

    const handVis = createSculptedHandVisuals(side, skinMat, shadowSkinMat, giDarkNavyMat, disposables);
    bones[handName].add(handVis.group);
    return handVis;
  };

  const leftHandVis = buildArmMeshes('L');
  const rightHandVis = buildArmMeshes('R');

  // --- Bleach Zanpakuto Katana Sockets (Orthodox = RightHand, Southpaw = LeftHand) ---
  const zanpakuto = buildZanpakutoSword(disposables);
  const rightSwordSocket = new THREE.Group();
  rightSwordSocket.name = 'RightSwordSocket';
  // Seated directly inside curled tightFist palm, angled forward ~28 deg along slash axis
  rightSwordSocket.position.set(0.016, -0.06, 0.008);
  rightSwordSocket.rotation.set(0.48, 0.0, 0.0);
  bones.RightHand.add(rightSwordSocket);

  const leftSwordSocket = new THREE.Group();
  leftSwordSocket.name = 'LeftSwordSocket';
  leftSwordSocket.position.set(-0.016, -0.06, 0.008);
  leftSwordSocket.rotation.set(0.48, 0.0, 0.0);
  bones.LeftHand.add(leftSwordSocket);

  rightSwordSocket.add(zanpakuto.group);
  zanpakuto.group.visible = false;
  let swordVisible = false;
  let swordSide: 'R' | 'L' = 'R';

  // Persistent Sword-in-Hand IK Constraint Handle Gizmo (locks visually to the active wrist socket)
  const swordIKHandleGroup = new THREE.Group();
  swordIKHandleGroup.name = 'SwordInHandIKHandle';
  const ikRingGeo = new THREE.TorusGeometry(0.058, 0.0042, 10, 28);
  const ikRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.9,
    depthTest: false,
  });
  const ikRing = new THREE.Mesh(ikRingGeo, ikRingMat);
  ikRing.renderOrder = 950;
  swordIKHandleGroup.add(ikRing);

  const ikDiamondGeo = new THREE.OctahedronGeometry(0.022, 0);
  const ikDiamondMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.95,
    depthTest: false,
  });
  const ikDiamond = new THREE.Mesh(ikDiamondGeo, ikDiamondMat);
  ikDiamond.renderOrder = 951;
  swordIKHandleGroup.add(ikDiamond);

  // Local constraint axis needles: +Z (blade forward cyan), +Y (edge normal amber), +X (wrist lateral rose)
  const axisGeoZ = new THREE.CylinderGeometry(0.0024, 0.0024, 0.14, 6);
  axisGeoZ.rotateX(Math.PI / 2);
  axisGeoZ.translate(0, 0, 0.07);
  const axisMatZ = new THREE.MeshBasicMaterial({ color: 0x38bdf8, depthTest: false });
  const axisZ = new THREE.Mesh(axisGeoZ, axisMatZ);
  axisZ.renderOrder = 951;
  swordIKHandleGroup.add(axisZ);

  const axisGeoY = new THREE.CylinderGeometry(0.0022, 0.0022, 0.09, 6);
  axisGeoY.translate(0, 0.045, 0);
  const axisMatY = new THREE.MeshBasicMaterial({ color: 0xfbbf24, depthTest: false });
  const axisY = new THREE.Mesh(axisGeoY, axisMatY);
  axisY.renderOrder = 951;
  swordIKHandleGroup.add(axisY);

  const axisGeoX = new THREE.CylinderGeometry(0.0022, 0.0022, 0.08, 6);
  axisGeoX.rotateZ(Math.PI / 2);
  axisGeoX.translate(0.04, 0, 0);
  const axisMatX = new THREE.MeshBasicMaterial({ color: 0xf43f5e, depthTest: false });
  const axisX = new THREE.Mesh(axisGeoX, axisMatX);
  axisX.renderOrder = 951;
  swordIKHandleGroup.add(axisX);

  disposables.push(
    ikRingGeo,
    ikRingMat,
    ikDiamondGeo,
    ikDiamondMat,
    axisGeoZ,
    axisMatZ,
    axisGeoY,
    axisMatY,
    axisGeoX,
    axisMatX,
  );
  rightSwordSocket.add(swordIKHandleGroup);
  swordIKHandleGroup.visible = false;
  let swordIKHandleVisible = false;

  // --- Quincy Reishi Spirit Bow (Heilig Bogen — anchored to bow hand in fighter root space!) ---
  const reishiBow = buildQuincyReishiBow(disposables);
  reishiBow.group.visible = false;
  root.add(reishiBow.group);
  let bowVisible = false;
  let bowSide: 'L' | 'R' = 'L';

  // --- Shonen Dual Gunslinger Pistols (Left: Silver Wolf, Right: Ebony Fang) ---
  const leftPistol = buildShonenPistol('silver', disposables);
  const rightPistol = buildShonenPistol('ebony', disposables);
  leftPistol.group.visible = false;
  rightPistol.group.visible = false;
  root.add(leftPistol.group);
  root.add(rightPistol.group);
  let pistolsVisible = false;

  // ============================================================================
  // 5. BLOUSED MARTIAL-ARTS GI TROUSERS & SCULPTED CONTOURED SHIN BOOTS
  // ============================================================================
  const hipCapGeo = new THREE.SphereGeometry(0.104, 16, 12);
  // Baggy martial-arts gi thigh trouser with athletic fullness & knee gather
  const thighGiGeo = createLatheProfile(
    [
      [0.088, -0.43],
      [0.104, -0.34],
      [0.114, -0.21],
      [0.108, -0.08],
      [0.098, 0.0],
    ],
    20,
    1.0,
    1.06,
  );
  const kneeCapGeo = new THREE.SphereGeometry(0.088, 16, 12);
  // Bloused lower gi pant tucking cleanly into the martial-arts boot cuff
  const calfGiGeo = createLatheProfile(
    [
      [0.068, -0.175],
      [0.098, -0.125],
      [0.096, -0.055],
      [0.086, 0.0],
    ],
    18,
    1.0,
    1.04,
  );
  const bootCuffGeo = new THREE.TorusGeometry(0.069, 0.015, 10, 20);
  bootCuffGeo.rotateX(Math.PI / 2);
  // Contoured shin & Achilles martial-arts boot shaft
  const bootShaftGeo = createLatheProfile(
    [
      [0.048, -0.41],
      [0.052, -0.35],
      [0.064, -0.26],
      [0.068, -0.175],
    ],
    18,
    0.94,
    1.08,
  );
  const bootLaceStripGeo = new THREE.BoxGeometry(0.022, 0.19, 0.018);
  const ankleCapGeo = new THREE.SphereGeometry(0.048, 14, 10);
  // Sculpted martial-arts boot foot vamp & traction sole (bottom flush at y = -0.07 local => 0.00m world!)
  const bootVampGeo = new THREE.CapsuleGeometry(0.045, 0.105, 8, 14);
  bootVampGeo.rotateX(Math.PI / 2);
  const bootSoleGeo = new THREE.CapsuleGeometry(0.048, 0.115, 6, 14);
  bootSoleGeo.rotateX(Math.PI / 2);
  const toeCapGeo = new THREE.SphereGeometry(0.044, 14, 10);

  disposables.push(
    hipCapGeo,
    thighGiGeo,
    kneeCapGeo,
    calfGiGeo,
    bootCuffGeo,
    bootShaftGeo,
    bootLaceStripGeo,
    ankleCapGeo,
    bootVampGeo,
    bootSoleGeo,
    toeCapGeo,
  );

  const buildLegMeshes = (side: 'L' | 'R') => {
    const upName: BoneName = side === 'L' ? 'LeftUpLeg' : 'RightUpLeg';
    const legName: BoneName = side === 'L' ? 'LeftLeg' : 'RightLeg';
    const footName: BoneName = side === 'L' ? 'LeftFoot' : 'RightFoot';
    const toeName: BoneName = side === 'L' ? 'LeftToeBase' : 'RightToeBase';

    const hipCap = new THREE.Mesh(hipCapGeo, giOrangeMat);
    hipCap.position.set(0, -0.015, 0);
    hipCap.castShadow = true;
    bones[upName].add(hipCap);

    const thigh = new THREE.Mesh(thighGiGeo, giOrangeMat);
    thigh.castShadow = true;
    bones[upName].add(thigh);

    const kneeCap = new THREE.Mesh(kneeCapGeo, giOrangeMat);
    kneeCap.position.set(0, -0.425, 0.008);
    kneeCap.castShadow = true;
    bones[upName].add(kneeCap);

    // Bloused upper calf trouser + gold-rimmed cuff + contoured navy & crimson martial boot
    const upperCalf = new THREE.Mesh(calfGiGeo, giOrangeMat);
    upperCalf.castShadow = true;
    bones[legName].add(upperCalf);

    const bootCuff = new THREE.Mesh(bootCuffGeo, goldTrimMat);
    bootCuff.position.set(0, -0.175, 0);
    bones[legName].add(bootCuff);

    const bootShaft = new THREE.Mesh(bootShaftGeo, giDarkNavyMat);
    bootShaft.castShadow = true;
    bones[legName].add(bootShaft);

    const laceStrip = new THREE.Mesh(bootLaceStripGeo, crimsonAccentMat);
    laceStrip.position.set(0, -0.285, 0.056);
    bones[legName].add(laceStrip);

    // Rounded ankle joint + contoured boot foot + flat rubber sole flush at y = -0.07 local
    const ankleCap = new THREE.Mesh(ankleCapGeo, giDarkNavyMat);
    bones[footName].add(ankleCap);

    const vamp = new THREE.Mesh(bootVampGeo, giDarkNavyMat);
    vamp.scale.set(1.04, 0.72, 1.0);
    vamp.position.set(0, -0.032, 0.044);
    vamp.castShadow = true;
    bones[footName].add(vamp);

    const sole = new THREE.Mesh(bootSoleGeo, bootSoleMat);
    sole.scale.set(1.06, 0.22, 1.04);
    sole.position.set(0, -0.060, 0.048);
    bones[footName].add(sole);

    // Contoured rounded boot toe cap on ToeBase (bottom flush at y = 0.00 local)
    const toeCap = new THREE.Mesh(toeCapGeo, giDarkNavyMat);
    toeCap.scale.set(1.02, 0.56, 1.28);
    toeCap.position.set(0, 0.025, 0.026);
    toeCap.castShadow = true;
    bones[toeName].add(toeCap);

    const toeStripe = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.010, 0.022), goldTrimMat);
    toeStripe.position.set(0, 0.046, 0.015);
    bones[toeName].add(toeStripe);
  };

  buildLegMeshes('L');
  buildLegMeshes('R');

  // ============================================================================
  // 6. 22-BONE OCTAHEDRAL SKELETON OVERLAY
  // ============================================================================
  const boneOverlayGroup = new THREE.Group();
  boneOverlayGroup.name = 'CombatBoneOverlay';
  boneOverlayGroup.visible = false;
  root.add(boneOverlayGroup);

  const jointMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    depthTest: true,
    transparent: true,
    opacity: 0.92,
  });
  const linkMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    depthTest: true,
    transparent: true,
    opacity: 0.85,
  });

  const jointGeo = new THREE.SphereGeometry(0.02, 10, 8);
  const linkGeo = new THREE.OctahedronGeometry(0.018, 0);
  disposables.push(jointMat, linkMat, jointGeo, linkGeo);

  const overlayJoints = {} as Record<BoneName, THREE.Mesh>;
  const overlayLinks: Array<{ mesh: THREE.Mesh; from: BoneName; to: BoneName }> = [];

  for (const def of COMBAT_BONE_DEFS) {
    const jm = new THREE.Mesh(jointGeo, jointMat);
    boneOverlayGroup.add(jm);
    overlayJoints[def.name] = jm;
    if (def.parent !== null) {
      const lm = new THREE.Mesh(linkGeo, linkMat);
      boneOverlayGroup.add(lm);
      overlayLinks.push({ mesh: lm, from: def.parent, to: def.name });
    }
  }

  // ============================================================================
  // 7. TAPERED 3D ENERGY SMEAR RIBBON TRAIL (high visibility from wide camera!)
  // ============================================================================
  const maxVerts = TRAIL_POINTS * 2;
  const trailPositions = new Float32Array(maxVerts * 3);
  const trailIndices: number[] = [];
  for (let i = 0; i < TRAIL_POINTS - 1; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2;
    const d = (i + 1) * 2 + 1;
    trailIndices.push(a, b, c, b, d, c);
  }
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
  trailGeo.setIndex(trailIndices);
  trailGeo.setDrawRange(0, 0);

  const trailMat = new THREE.MeshBasicMaterial({
    color: 0xffb830,
    transparent: true,
    opacity: 0.68,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  disposables.push(trailGeo, trailMat);

  const trailLine = new THREE.Mesh(trailGeo, trailMat);
  trailLine.frustumCulled = false;
  root.add(trailLine);

  // Live Striking-Limb Reach Indicator Orb
  const reachMarker = new THREE.Group();
  const orbMat = new THREE.MeshBasicMaterial({
    color: 0xff5a1f,
    transparent: true,
    opacity: 0.85,
  });
  const orbGeo = new THREE.SphereGeometry(0.036, 14, 12);
  disposables.push(orbMat, orbGeo);
  const reachOrb = new THREE.Mesh(orbGeo, orbMat);
  reachMarker.add(reachOrb);
  root.add(reachMarker);

  const historyBuf: Array<[number, number, number]> = [];
  const swordTipBuf: Array<[number, number, number]> = [];
  const swordMidBuf: Array<[number, number, number]> = [];
  let lastLimb: LimbCode | null = null;
  let lastFrameIdx = -1;

  // Reusable scratch vectors (zero per-frame allocations)
  const _vA = new THREE.Vector3();
  const _vB = new THREE.Vector3();
  const _vDir = new THREE.Vector3();
  const _vUp = new THREE.Vector3(0, 1, 0);
  const _vSide = new THREE.Vector3();
  const _qAlign = new THREE.Quaternion();
  const _vSwordTip = new THREE.Vector3();
  const _vSwordMid = new THREE.Vector3();
  const _vBowHand = new THREE.Vector3();
  const _vDrawHand = new THREE.Vector3();
  const _vBowAim = new THREE.Vector3();
  const _vBowNock = new THREE.Vector3();
  const _vBowMid = new THREE.Vector3();
  const _mBowBasis = new THREE.Matrix4();
  const _vBowRight = new THREE.Vector3();
  const _vBowUp = new THREE.Vector3();
  const _vBowRelease = new THREE.Vector3();
  const _qRootInv = new THREE.Quaternion();

  const updateBoneOverlay = () => {
    if (!boneOverlayGroup.visible) return;
    root.updateMatrixWorld(true);
    for (const def of COMBAT_BONE_DEFS) {
      bones[def.name].getWorldPosition(_vA);
      root.worldToLocal(_vA);
      overlayJoints[def.name].position.copy(_vA);
    }
    for (const link of overlayLinks) {
      bones[link.from].getWorldPosition(_vA);
      bones[link.to].getWorldPosition(_vB);
      root.worldToLocal(_vA);
      root.worldToLocal(_vB);
      _vDir.subVectors(_vB, _vA);
      const len = _vDir.length();
      if (len > 1e-4) {
        link.mesh.visible = true;
        link.mesh.position.copy(_vA).addScaledVector(_vDir, 0.5);
        _vDir.divideScalar(len);
        _qAlign.setFromUnitVectors(_vUp, _vDir);
        link.mesh.quaternion.copy(_qAlign);
        link.mesh.scale.set(1, len / 0.036, 1);
      } else {
        link.mesh.visible = false;
      }
    }
  };

  const resetTrail = () => {
    historyBuf.length = 0;
    swordTipBuf.length = 0;
    swordMidBuf.length = 0;
    lastFrameIdx = -1;
    trailPositions.fill(0);
    trailGeo.setDrawRange(0, 0);
    trailGeo.attributes.position.needsUpdate = true;
  };

  const setSwordMode = (visible: boolean, side: 'R' | 'L') => {
    if (swordVisible !== visible || swordSide !== side) {
      resetTrail();
    }
    swordVisible = visible;
    swordSide = side;
    zanpakuto.group.visible = visible;
    const targetSocket = side === 'L' ? leftSwordSocket : rightSwordSocket;
    if (zanpakuto.group.parent !== targetSocket) {
      targetSocket.add(zanpakuto.group);
    }
    if (swordIKHandleGroup.parent !== targetSocket) {
      targetSocket.add(swordIKHandleGroup);
    }
    swordIKHandleGroup.visible = visible && swordIKHandleVisible;
  };

  const setSwordIKHandleVisible = (visible: boolean) => {
    swordIKHandleVisible = visible;
    swordIKHandleGroup.visible = swordVisible && visible;
  };

  const setBowMode = (visible: boolean, side: 'L' | 'R') => {
    if (bowVisible !== visible || bowSide !== side) {
      resetTrail();
    }
    bowVisible = visible;
    bowSide = side;
    reishiBow.group.visible = visible;
  };

  const setPistolsMode = (visible: boolean) => {
    if (pistolsVisible !== visible) {
      resetTrail();
    }
    pistolsVisible = visible;
    leftPistol.group.visible = visible;
    rightPistol.group.visible = visible;
  };

  const getBowReleaseOriginWorld = (): [number, number, number] | null => {
    if (!bowVisible) return null;
    root.updateMatrixWorld(true);
    reishiBow.releaseOriginMarker.getWorldPosition(_vBowRelease);
    return [_vBowRelease.x, _vBowRelease.y, _vBowRelease.z];
  };

  const getPistolMuzzleWorld = (side: 'L' | 'R'): [number, number, number] | null => {
    if (!pistolsVisible) return null;
    root.updateMatrixWorld(true);
    const marker = side === 'L' ? leftPistol.muzzleMarker : rightPistol.muzzleMarker;
    marker.getWorldPosition(_vBowRelease);
    return [_vBowRelease.x, _vBowRelease.y, _vBowRelease.z];
  };

  const updateBowChargeState = (
    drawTension: number,
    isHeavyCharge: boolean,
    isReleaseFlash: boolean,
    aimDirWorld?: [number, number, number] | null,
    timeSec = 0,
  ) => {
    if (!bowVisible) return;
    root.updateMatrixWorld(true);
    const bowHandBone = bowSide === 'L' ? bones.LeftHand : bones.RightHand;
    const drawHandBone = bowSide === 'L' ? bones.RightHand : bones.LeftHand;
    bowHandBone.getWorldPosition(_vBowHand);
    drawHandBone.getWorldPosition(_vDrawHand);
    root.worldToLocal(_vBowHand);
    root.worldToLocal(_vDrawHand);

    // Offset bow slightly into palm center
    reishiBow.group.position.copy(_vBowHand);

    // Orient bow cleanly along firing vector (+Z toward target) with subtle anime cant
    if (aimDirWorld) {
      _vBowAim.set(aimDirWorld[0], aimDirWorld[1], aimDirWorld[2]);
      root.getWorldQuaternion(_qRootInv).invert();
      _vBowAim.applyQuaternion(_qRootInv);
    } else {
      _vBowAim.subVectors(_vBowHand, _vDrawHand);
      if (_vBowAim.lengthSq() < 0.04) _vBowAim.set(0, 0, 1);
    }
    _vBowAim.normalize();

    // Hide defensive hex-shield during normal archery draw/release
    reishiBow.shieldGroup.visible = false;

    // Build orthonormal bow frame: +Z = aim forward, +Y = upright with slight stylish 12deg cant
    const cantRad = (bowSide === 'L' ? 0.20 : -0.20) * (isHeavyCharge ? 1.25 : 0.85);
    _vBowUp.set(Math.sin(cantRad), Math.cos(cantRad), 0);
    if (Math.abs(_vBowAim.dot(_vBowUp)) > 0.94) {
      _vBowUp.set(0, 0, -1);
    }
    _vBowRight.crossVectors(_vBowUp, _vBowAim).normalize();
    _vBowUp.crossVectors(_vBowAim, _vBowRight).normalize();
    _mBowBasis.makeBasis(_vBowRight, _vBowUp, _vBowAim);
    reishiBow.group.quaternion.setFromRotationMatrix(_mBowBasis);
    reishiBow.group.updateMatrixWorld(true);

    // Transform draw hand into bow-local space to drive the live elastic Reishi bowstring!
    _vBowNock.copy(_vDrawHand);
    root.localToWorld(_vBowNock);
    reishiBow.group.worldToLocal(_vBowNock);

    const tautClampZ = Math.min(-0.18, Math.max(-0.78, _vBowNock.z));
    const pullFactor = Math.max(0, Math.min(1, drawTension));
    // Blend smoothly between straight resting string (z=-0.18) and fully pulled draw-hand nock
    const nockX = _vBowNock.x * 0.35 * pullFactor;
    const nockY = Math.max(-0.22, Math.min(0.22, _vBowNock.y * 0.45 * pullFactor));
    const nockZ = -0.18 + (tautClampZ + 0.18) * pullFactor;
    _vBowNock.set(nockX, nockY, nockZ);

    const alignStringSeg = (mesh: THREE.Mesh, tip: THREE.Vector3, nock: THREE.Vector3) => {
      _vBowMid.addVectors(tip, nock).multiplyScalar(0.5);
      mesh.position.copy(_vBowMid);
      _vDir.subVectors(nock, tip);
      const segLen = Math.max(0.01, _vDir.length());
      _vDir.divideScalar(segLen);
      _qAlign.setFromUnitVectors(_vUp, _vDir);
      mesh.quaternion.copy(_qAlign);
      const thick = isReleaseFlash ? 2.4 : isHeavyCharge ? 1.55 : 1.0 + pullFactor * 0.45;
      mesh.scale.set(thick, segLen, thick);
    };
    alignStringSeg(reishiBow.stringUpper, reishiBow.topTipLocal, _vBowNock);
    alignStringSeg(reishiBow.stringLower, reishiBow.bottomTipLocal, _vBowNock);

    // Show & charge the nocked Reishi Spirit Arrow while pulling string back
    const showNocked = pullFactor > 0.12 && !isReleaseFlash;
    reishiBow.nockedArrowGroup.visible = showNocked;
    if (showNocked) {
      reishiBow.nockedArrowGroup.position.set(nockX * 0.35, nockY * 0.35, nockZ + 0.24);
      const arrowScale = isHeavyCharge ? 1.15 + pullFactor * 0.32 : 0.92 + pullFactor * 0.18;
      reishiBow.nockedArrowGroup.scale.set(arrowScale, arrowScale, 0.95 + pullFactor * 0.22);
    }

    // Spin & flare the sacred Quincy pentacle halo ring!
    reishiBow.haloRing.rotation.z = timeSec * (isHeavyCharge ? 5.2 : 2.6);
    const haloScale = isReleaseFlash ? 1.65 : isHeavyCharge ? 1.15 + pullFactor * 0.35 : 0.85 + pullFactor * 0.25;
    reishiBow.haloRing.scale.setScalar(haloScale);

    const energyHex = isReleaseFlash ? 0xffffff : isHeavyCharge ? 0xa855f7 : 0x38bdf8;
    reishiBow.coreMat.emissive.setHex(isReleaseFlash ? 0x7dd3fc : isHeavyCharge ? 0x6366f1 : 0x0ea5e9);
    reishiBow.coreMat.emissiveIntensity = isReleaseFlash ? 3.2 : isHeavyCharge ? 2.4 : 1.65 + pullFactor * 0.8;
    reishiBow.auraMat.color.setHex(energyHex);
    reishiBow.auraMat.opacity = isReleaseFlash ? 0.85 : 0.36 + pullFactor * 0.28;
    reishiBow.haloMat.color.setHex(isReleaseFlash ? 0xffffff : isHeavyCharge ? 0xc084fc : 0x7dd3fc);
    reishiBow.haloMat.opacity = isReleaseFlash ? 0.96 : 0.55 + pullFactor * 0.35;
  };

  const _vPistolHand = new THREE.Vector3();
  const _vPistolFore = new THREE.Vector3();
  const _vPistolAim = new THREE.Vector3();
  const _vPistolTargetLocal = new THREE.Vector3();
  const _vPistolUp = new THREE.Vector3();
  const _vPistolRight = new THREE.Vector3();
  const _mPistolBasis = new THREE.Matrix4();
  const _qRecoilKick = new THREE.Quaternion();
  const _vXAxis = new THREE.Vector3(1, 0, 0);

  const updateDualPistolsState = (
    leftFirePulse: number,
    rightFirePulse: number,
    aimTargetWorld: [number, number, number],
    aimBlend: number,
    isHeavyCharge: boolean,
    timeSec = 0,
  ) => {
    if (!pistolsVisible) return;
    root.updateMatrixWorld(true);

    // Transform world dummy aim target into fighter root local space
    _vPistolTargetLocal.set(aimTargetWorld[0], aimTargetWorld[1], aimTargetWorld[2]);
    root.worldToLocal(_vPistolTargetLocal);

    // Transform fighter Hips up-axis into root space so pistols invert cleanly during upside-down jumps, cartwheels & backflips!
    const _hipsQ = bones.Hips.quaternion;
    const hipsUpX = 2 * (_hipsQ.x * _hipsQ.y - _hipsQ.w * _hipsQ.z);
    const hipsUpY = 1 - 2 * (_hipsQ.x * _hipsQ.x + _hipsQ.z * _hipsQ.z);
    const hipsUpZ = 2 * (_hipsQ.y * _hipsQ.z + _hipsQ.w * _hipsQ.x);

    const updateOnePistol = (
      pistol: ShonenPistolBuild,
      handBone: THREE.Group,
      foreBone: THREE.Group,
      sideSign: 1 | -1,
      firePulse: number,
    ) => {
      handBone.getWorldPosition(_vPistolHand);
      foreBone.getWorldPosition(_vPistolFore);
      root.worldToLocal(_vPistolHand);
      root.worldToLocal(_vPistolFore);

      // Forearm-to-wrist natural barrel direction (points along arm extension!)
      _vDir.subVectors(_vPistolHand, _vPistolFore);
      if (_vDir.lengthSq() < 1e-4) _vDir.set(0, 0, 1);
      _vDir.normalize();

      // Seat grip snugly inside palm slightly past wrist joint
      pistol.group.position.copy(_vPistolHand).addScaledVector(_vDir, 0.055);

      // Blend cleanly between target-locked gun-fu aim & natural forearm carry (cold smoke-blow / hip-drop!)
      _vPistolAim.subVectors(_vPistolTargetLocal, pistol.group.position);
      if (_vPistolAim.lengthSq() < 1e-4) _vPistolAim.set(0, 0, 1);
      _vPistolAim.normalize();

      const blend = Math.max(0, Math.min(1, firePulse > 0.05 ? 1.0 : aimBlend));
      _vPistolAim.lerpVectors(_vDir, _vPistolAim, blend).normalize();

      // Stylish Shonen gun-kata cant relative to body up-axis (inverts naturally when upside-down or cartwheeling!)
      const cantRad = sideSign * (0.14 + firePulse * 0.24 + (isHeavyCharge ? 0.12 : 0));
      _vPistolUp.set(hipsUpX, hipsUpY, hipsUpZ);
      if (_vPistolUp.lengthSq() < 1e-4) _vPistolUp.set(0, 1, 0);
      _vPistolUp.normalize();
      if (Math.abs(_vPistolAim.dot(_vPistolUp)) > 0.92) {
        _vPistolUp.set(0, 0, -1);
      }
      _vPistolRight.crossVectors(_vPistolUp, _vPistolAim).normalize();
      _vPistolUp.crossVectors(_vPistolAim, _vPistolRight).normalize();
      // Apply subtle gun-kata roll cant around aim axis
      const cosC = Math.cos(cantRad);
      const sinC = Math.sin(cantRad);
      const upX = _vPistolUp.x * cosC + _vPistolRight.x * sinC;
      const upY = _vPistolUp.y * cosC + _vPistolRight.y * sinC;
      const upZ = _vPistolUp.z * cosC + _vPistolRight.z * sinC;
      _vPistolUp.set(upX, upY, upZ).normalize();
      _vPistolRight.crossVectors(_vPistolUp, _vPistolAim).normalize();
      _mPistolBasis.makeBasis(_vPistolRight, _vPistolUp, _vPistolAim);
      pistol.group.quaternion.setFromRotationMatrix(_mPistolBasis);

      // Crisp upward muzzle-kick recoil & slide blowback on firing frames!
      if (firePulse > 0.01) {
        const kickRad = -(isHeavyCharge ? 0.34 : 0.24) * firePulse;
        _qRecoilKick.setFromAxisAngle(_vXAxis, kickRad);
        pistol.group.quaternion.multiply(_qRecoilKick);
      }
      pistol.slideGroup.position.z = -0.052 * firePulse;

      // Blazing 3D Muzzle Flash Star + pulsing spirit-energy chamber glow!
      const showFlash = firePulse > 0.12;
      pistol.muzzleFlashGroup.visible = showFlash;
      if (showFlash) {
        const sc = (isHeavyCharge ? 1.65 : 1.15) * (0.65 + firePulse * 0.65);
        pistol.muzzleFlashGroup.scale.set(sc, sc, sc * 1.15);
        pistol.muzzleFlashGroup.rotation.z = timeSec * 18 + sideSign * 1.2;
        pistol.flashMat.opacity = Math.min(1, firePulse * 1.15);
        pistol.ringMat.opacity = Math.min(0.95, firePulse);
      }
      pistol.coreMat.emissiveIntensity = 1.45 + firePulse * 2.6 + (isHeavyCharge ? 0.9 : 0);
    };

    updateOnePistol(leftPistol, bones.LeftHand, bones.LeftForeArm, 1, leftFirePulse);
    updateOnePistol(rightPistol, bones.RightHand, bones.RightForeArm, -1, rightFirePulse);
  };

  const getSwordTipWorld = (): [number, number, number] | null => {
    if (!swordVisible) return null;
    root.updateMatrixWorld(true);
    zanpakuto.tipMarker.getWorldPosition(_vSwordTip);
    return [_vSwordTip.x, _vSwordTip.y, _vSwordTip.z];
  };

  const applySolvedFrame = (
    frame: CombatSolvedFrame,
    activeLimb: LimbCode,
    showTrail: boolean,
    isContactWindow: boolean,
    isHeavySequence = false,
  ) => {
    bones.Hips.position.set(frame.hipsPos[0], frame.hipsPos[1], frame.hipsPos[2]);
    for (const def of COMBAT_BONE_DEFS) {
      const q = frame.localQuats[def.name];
      bones[def.name].quaternion.set(q[0], q[1], q[2], q[3]);
    }

    // Lock weapon hand(s) cleanly to tightFist visually when sword, bow, or dual pistols are equipped
    const leftPose =
      pistolsVisible || (swordVisible && swordSide === 'L') || (bowVisible && bowSide === 'L')
        ? 'tightFist'
        : frame.leftHandPose;
    const rightPose =
      pistolsVisible || (swordVisible && swordSide === 'R') || (bowVisible && bowSide === 'R')
        ? 'tightFist'
        : frame.rightHandPose;
    leftHandVis.setPose(leftPose);
    rightHandVis.setPose(rightPose);
    updateBoneOverlay();

    // Update Zanpakuto Reiatsu glow & IK handle pulse on contact / heavy sequences!
    if (swordVisible) {
      zanpakuto.reiatsuMat.color.setHex(
        isContactWindow ? 0xff2a3c : isHeavySequence ? 0xf59e0b : 0x38bdf8,
      );
      zanpakuto.reiatsuMat.opacity = isContactWindow ? 0.96 : isHeavySequence ? 0.78 : 0.52;
      ikRingMat.color.setHex(isContactWindow ? 0xff2a3c : isHeavySequence ? 0xfbbf24 : 0x38bdf8);
    }

    const swordLimb: LimbCode = swordSide === 'L' ? 'LH' : 'RH';
    // Render procedural katana blade-swing arcs whenever sword is equipped on sword strikes OR any heavy attack sequence!
    const useBladeRibbon = swordVisible && (activeLimb === swordLimb || isHeavySequence);

    const strikePt = frame.strikeWorldPos[activeLimb] ?? frame.strikeWorldPos.RH;
    if ((!useBladeRibbon && activeLimb !== lastLimb) || frame.frame < lastFrameIdx - 2) {
      historyBuf.length = 0;
      swordTipBuf.length = 0;
      swordMidBuf.length = 0;
    }
    lastLimb = activeLimb;
    lastFrameIdx = frame.frame;

    if (showTrail) {
      if (useBladeRibbon) {
        // Wide dramatic procedural katana slash crescent ribbon sweeping between blade tip (kissaki) and mid-blade!
        root.updateMatrixWorld(true);
        zanpakuto.tipMarker.getWorldPosition(_vSwordTip);
        zanpakuto.midMarker.getWorldPosition(_vSwordMid);
        root.worldToLocal(_vSwordTip);
        root.worldToLocal(_vSwordMid);
        swordTipBuf.push([_vSwordTip.x, _vSwordTip.y, _vSwordTip.z]);
        swordMidBuf.push([_vSwordMid.x, _vSwordMid.y, _vSwordMid.z]);
        const maxTrailPts = isHeavySequence ? TRAIL_POINTS : Math.min(20, TRAIL_POINTS);
        while (swordTipBuf.length > maxTrailPts) {
          swordTipBuf.shift();
          swordMidBuf.shift();
        }
        const count = swordTipBuf.length;
        // Measure cumulative tip arc distance so stationary idle stances don't clump
        let arcDist = 0;
        for (let i = 1; i < count; i++) {
          const a = swordTipBuf[i - 1];
          const b = swordTipBuf[i];
          arcDist += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        }
        if (count >= 2 && arcDist > 0.08) {
          for (let i = 0; i < count; i++) {
            const tip = swordTipBuf[i];
            const mid = swordMidBuf[i];
            // Taper the tail smoothly toward the tip so the crescent forms a razor-sharp anime slash arc!
            const t = i / (count - 1);
            const widthBoost = isHeavySequence ? 1.18 : 1.0;
            const blend = Math.min(1.0, t * t * widthBoost);
            const innerX = tip[0] + (mid[0] - tip[0]) * blend;
            const innerY = tip[1] + (mid[1] - tip[1]) * blend;
            const innerZ = tip[2] + (mid[2] - tip[2]) * blend;

            const baseIdx = i * 6;
            trailPositions[baseIdx] = tip[0];
            trailPositions[baseIdx + 1] = tip[1];
            trailPositions[baseIdx + 2] = tip[2];
            trailPositions[baseIdx + 3] = innerX;
            trailPositions[baseIdx + 4] = innerY;
            trailPositions[baseIdx + 5] = innerZ;
          }
          trailGeo.setDrawRange(0, (count - 1) * 6);
          trailGeo.attributes.position.needsUpdate = true;
          trailLine.visible = true;
          // Crimson Getsuga flash on contact, molten gold on heavy attack arcs, cyan spiritual pressure on light slashes!
          trailMat.color.setHex(
            isContactWindow ? 0xff2238 : isHeavySequence ? 0xf59e0b : 0x38bdf8,
          );
          trailMat.opacity = isContactWindow ? 0.88 : isHeavySequence ? 0.74 : 0.62;
        } else {
          trailLine.visible = false;
        }
        reachMarker.visible = true;
        reachMarker.position.copy(_vSwordTip);
        reachMarker.scale.setScalar(isContactWindow ? 1.55 : isHeavySequence ? 0.95 : 0.72);
        orbMat.color.setHex(isContactWindow ? 0xff2238 : isHeavySequence ? 0xf59e0b : 0x38bdf8);
      } else {
        historyBuf.push([strikePt[0], strikePt[1], strikePt[2]]);
        if (historyBuf.length > TRAIL_POINTS) historyBuf.shift();

        const count = historyBuf.length;
        if (count >= 2) {
          for (let i = 0; i < count; i++) {
            const cur = historyBuf[i];
            const prev = historyBuf[Math.max(0, i - 1)];
            const next = historyBuf[Math.min(count - 1, i + 1)];
            _vDir.set(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]);
            if (_vDir.lengthSq() < 1e-6) _vDir.set(0, 0, 1);
            _vDir.normalize();
            // Ribbon perpendicular width tapers smoothly from tail (0) to strike tip (0.048m)
            _vSide.crossVectors(_vDir, _vUp);
            if (_vSide.lengthSq() < 1e-4) _vSide.set(1, 0, 0);
            _vSide.normalize();
            const t = i / (count - 1);
            const halfW = 0.004 + t * t * 0.048;

            const baseIdx = i * 6;
            trailPositions[baseIdx] = cur[0] + _vSide.x * halfW;
            trailPositions[baseIdx + 1] = cur[1] + _vSide.y * halfW + halfW * 0.35;
            trailPositions[baseIdx + 2] = cur[2] + _vSide.z * halfW;

            trailPositions[baseIdx + 3] = cur[0] - _vSide.x * halfW;
            trailPositions[baseIdx + 4] = cur[1] - _vSide.y * halfW - halfW * 0.35;
            trailPositions[baseIdx + 5] = cur[2] - _vSide.z * halfW;
          }
          trailGeo.setDrawRange(0, (count - 1) * 6);
          trailGeo.attributes.position.needsUpdate = true;
          trailLine.visible = true;
          trailMat.color.setHex(isContactWindow ? 0xff4030 : 0xffb830);
          trailMat.opacity = 0.68;
        } else {
          trailLine.visible = false;
        }

        reachMarker.visible = true;
        reachMarker.position.set(strikePt[0], strikePt[1], strikePt[2]);
        reachMarker.scale.setScalar(isContactWindow ? 1.55 : 0.78);
        orbMat.color.setHex(isContactWindow ? 0xef4444 : 0xf59e0b);
      }
    } else {
      trailLine.visible = false;
      reachMarker.visible = false;
    }
  };

  const setBoneOverlayMode = (visible: boolean, xray: boolean) => {
    boneOverlayGroup.visible = visible;
    jointMat.depthTest = !xray;
    linkMat.depthTest = !xray;
    const jOrder = xray ? 999 : 0;
    const lOrder = xray ? 998 : 0;
    for (const def of COMBAT_BONE_DEFS) {
      overlayJoints[def.name].renderOrder = jOrder;
    }
    for (const link of overlayLinks) {
      link.mesh.renderOrder = lOrder;
    }
    if (visible) updateBoneOverlay();
  };

  // Pre-allocated scratch math objects for zero-GC procedural airborne target aiming
  const _vAimTargetLocal = new THREE.Vector3();
  const _vAimChestLocal = new THREE.Vector3();
  const _vAimDelta = new THREE.Vector3();
  const _qAimPitch = new THREE.Quaternion();
  const _qAimYaw = new THREE.Quaternion();
  const _qAimStep = new THREE.Quaternion();
  const _vYAxis = new THREE.Vector3(0, 1, 0);

  /**
   * Procedurally pitches and yaws the fighter's spine, neck, head, shoulders, and arms
   * toward an airborne opponent during ranged attacks (Bow & Dual Pistols), blending
   * naturally into the authored animation while automatically yielding during inverted
   * acrobatics (upside-down jumps, backflips, cartwheels) and recovery poses.
   */
  const applyProceduralAimTarget = (
    targetWorld: [number, number, number],
    weight: number,
    mode: 'bow' | 'pistols',
  ) => {
    const clampedWeight = Math.max(0, Math.min(1, weight));
    if (clampedWeight <= 0.01) return;

    root.updateMatrixWorld(true);

    // Check hips upright orientation so inverted flips, cartwheels, and backflips stay 100% authentic!
    const hq = bones.Hips.quaternion;
    const hipsUpY = 1 - 2 * (hq.x * hq.x + hq.z * hq.z);
    const uprightFactor = Math.max(0, Math.min(1, (hipsUpY - 0.32) / 0.48));
    const effectiveWeight = clampedWeight * uprightFactor;
    if (effectiveWeight <= 0.01) return;

    _vAimTargetLocal.set(targetWorld[0], targetWorld[1], targetWorld[2]);
    root.worldToLocal(_vAimTargetLocal);

    bones.Spine2.getWorldPosition(_vAimChestLocal);
    root.worldToLocal(_vAimChestLocal);

    _vAimDelta.subVectors(_vAimTargetLocal, _vAimChestLocal);
    const horizDist = Math.hypot(_vAimDelta.x, _vAimDelta.z);
    if (horizDist < 0.15) return;

    // In Three.js fighter local space (+X left, +Y up, +Z forward):
    // Negative rotation around local +X pitches torso/head/arms UPWARD toward +Y!
    const rawElevRad = Math.atan2(_vAimDelta.y, horizDist);
    // Subtract gentle baseline eye/chest offset (~0.06 rad) so grounded opponents don't over-pitch
    const targetPitchRad = Math.max(-0.92, Math.min(0.35, -rawElevRad)) * effectiveWeight;

    // Horizontal yaw toward target relative to fighter forward +Z
    const rawYawRad = Math.atan2(_vAimDelta.x, Math.max(0.2, _vAimDelta.z));
    const targetYawRad = Math.max(-0.55, Math.min(0.55, rawYawRad)) * effectiveWeight;

    if (Math.abs(targetPitchRad) < 0.015 && Math.abs(targetYawRad) < 0.015) return;

    const applyBonePitchYaw = (bone: THREE.Group, pitchShare: number, yawShare: number) => {
      _qAimYaw.setFromAxisAngle(_vYAxis, targetYawRad * yawShare);
      _qAimPitch.setFromAxisAngle(_vXAxis, targetPitchRad * pitchShare);
      _qAimStep.multiplyQuaternions(_qAimYaw, _qAimPitch);
      bone.quaternion.premultiply(_qAimStep).normalize();
    };

    // Anatomically smooth kinematic distribution: spine arches naturally, neck/head lock eyes on airborne target!
    applyBonePitchYaw(bones.Spine, 0.12, 0.12);
    applyBonePitchYaw(bones.Spine1, 0.16, 0.16);
    applyBonePitchYaw(bones.Spine2, 0.22, 0.22);
    applyBonePitchYaw(bones.Neck, 0.16, 0.18);
    applyBonePitchYaw(bones.Head, 0.30, 0.28);

    // Subtle shoulder & arm elevation so bow grip, bowstring line, and dual pistol barrels track upward naturally
    if (mode === 'bow') {
      const bowShoulder = bowSide === 'L' ? bones.LeftShoulder : bones.RightShoulder;
      const bowArm = bowSide === 'L' ? bones.LeftArm : bones.RightArm;
      const drawArm = bowSide === 'L' ? bones.RightArm : bones.LeftArm;
      applyBonePitchYaw(bowShoulder, 0.14, 0.06);
      applyBonePitchYaw(bowArm, 0.36, 0.12);
      // Draw hand dips slightly below bow line to keep a believable archer draw plane!
      applyBonePitchYaw(drawArm, 0.22, 0.08);
    } else {
      applyBonePitchYaw(bones.LeftShoulder, 0.10, 0.05);
      applyBonePitchYaw(bones.RightShoulder, 0.10, 0.05);
      applyBonePitchYaw(bones.LeftArm, 0.32, 0.10);
      applyBonePitchYaw(bones.RightArm, 0.32, 0.10);
    }

    root.updateMatrixWorld(true);
    updateBoneOverlay();
  };

  // Pre-allocated scratch euler/quats for Burst Zone defensive bow-shield & gun-kata weave poses
  const _eGuard = new THREE.Euler(0, 0, 0, 'XYZ');
  const _qGuardTarget = new THREE.Quaternion();
  const _vZAxis = new THREE.Vector3(0, 0, 1);

  /**
   * Defensive Quincy Reishi Bow-Shield Stance:
   * Holds the glowing Reishi Bow diagonally across the chest/head like a spirit-energy buckler
   * with a flaring hexagonal Blut Vene barrier, bracing knees & torso against incoming melee
   * slashes/punches, OR driving the bow limbs forward in a close-quarters shield riposte bash!
   */
  const applyBowShieldParryPose = (
    weight: number,
    impactPulse: number,
    parryTilt: number,
    isCounterBash: boolean,
    timeSec = 0,
  ) => {
    if (!bowVisible) return;
    const w = Math.max(0, Math.min(1, weight));
    if (w <= 0.01) {
      reishiBow.shieldGroup.visible = false;
      return;
    }

    const s = bowSide === 'L' ? 1 : -1;
    const bash = isCounterBash ? 1 : 0;
    const recoil = Math.max(0, Math.min(1, impactPulse));

    const slerpBone = (bone: THREE.Group, rx: number, ry: number, rz: number, blend: number) => {
      _eGuard.set(rx, ry, rz, 'XYZ');
      _qGuardTarget.setFromEuler(_eGuard);
      bone.quaternion.slerp(_qGuardTarget, Math.max(0, Math.min(1, blend)));
    };

    // Low braced martial defensive posture (hips drop slightly & coil back on impact!)
    bones.Hips.position.y = bones.Hips.position.y * (1 - w * 0.35) + (0.86 - recoil * 0.05) * (w * 0.35);
    bones.Hips.position.z = bones.Hips.position.z * (1 - w * 0.6) + (bash * 0.14 - recoil * 0.1) * (w * 0.6);

    slerpBone(bones.Hips, 0.12 + recoil * 0.08, -s * (0.42 - bash * 0.52), -s * 0.06, w * 0.82);
    slerpBone(bones.Spine, 0.14 + recoil * 0.12, s * (0.16 + bash * 0.25), 0, w * 0.85);
    slerpBone(bones.Spine1, 0.1, s * (0.14 + bash * 0.22), 0, w * 0.85);
    slerpBone(bones.Spine2, 0.06 - bash * 0.1, s * (0.1 + bash * 0.18), 0, w * 0.85);
    slerpBone(bones.Neck, -0.1, -s * 0.12, 0, w * 0.85);
    slerpBone(bones.Head, -0.08, -s * 0.14, 0, w * 0.9);

    // Planted defensive martial legs (front knee bent, rear leg braced back!)
    const leadThigh = bowSide === 'L' ? bones.LeftUpLeg : bones.RightUpLeg;
    const leadShin = bowSide === 'L' ? bones.LeftLeg : bones.RightLeg;
    const rearThigh = bowSide === 'L' ? bones.RightUpLeg : bones.LeftUpLeg;
    const rearShin = bowSide === 'L' ? bones.RightLeg : bones.LeftLeg;
    slerpBone(leadThigh, -0.46, s * 0.12, -s * 0.14, w * 0.72);
    slerpBone(leadShin, 0.62, 0, 0, w * 0.72);
    slerpBone(rearThigh, 0.22, -s * 0.18, s * 0.18, w * 0.72);
    slerpBone(rearShin, 0.34, 0, 0, w * 0.72);

    // Bow Arm: Raised across chest/forehead in a rock-solid diagonal tonfa/shield guard (or shoving forward on counter bash!)
    const bowArm = bowSide === 'L' ? bones.LeftArm : bones.RightArm;
    const bowFore = bowSide === 'L' ? bones.LeftForeArm : bones.RightForeArm;
    const supportArm = bowSide === 'L' ? bones.RightArm : bones.LeftArm;
    const supportFore = bowSide === 'L' ? bones.RightForeArm : bones.LeftForeArm;

    slerpBone(
      bowArm,
      -0.95 - bash * 0.35 + recoil * 0.18,
      -s * (0.58 - bash * 0.38),
      s * (0.52 - bash * 0.2),
      w * 0.92,
    );
    slerpBone(
      bowFore,
      -0.42 + bash * 0.28,
      -s * (0.95 - bash * 0.35),
      s * 0.34,
      w * 0.92,
    );

    // Support / Free Arm: Braced tightly behind the bow riser to absorb steel/ki-fist shockwaves!
    slerpBone(
      supportArm,
      -0.88 - bash * 0.25,
      s * (0.72 - bash * 0.3),
      -s * 0.42,
      w * 0.9,
    );
    slerpBone(
      supportFore,
      -0.36,
      s * (1.12 - bash * 0.45),
      -s * 0.28,
      w * 0.9,
    );

    root.updateMatrixWorld(true);

    // Position the Reishi Bow squarely across the defensive guard plane right on the braced bow hand!
    const bowHandBone = bowSide === 'L' ? bones.LeftHand : bones.RightHand;
    bowHandBone.getWorldPosition(_vBowHand);
    root.worldToLocal(_vBowHand);
    reishiBow.group.position.copy(_vBowHand);

    // Tilt the bow sharply across the body (diagonal buckler/tonfa angle!) facing straight forward (+Z)
    _vBowAim.set(0, 0.08 * recoil, 1).normalize();
    const shieldCant = s * (0.86 + parryTilt * 0.32 - bash * 0.45);
    _vBowUp.set(Math.sin(shieldCant), Math.cos(shieldCant), 0).normalize();
    _vBowRight.crossVectors(_vBowUp, _vBowAim).normalize();
    _vBowUp.crossVectors(_vBowAim, _vBowRight).normalize();
    _mBowBasis.makeBasis(_vBowRight, _vBowUp, _vBowAim);
    reishiBow.group.quaternion.setFromRotationMatrix(_mBowBasis);
    reishiBow.group.updateMatrixWorld(true);

    // Keep bowstring straight & blazing as an energy parry edge, hide arrow
    reishiBow.nockedArrowGroup.visible = false;
    _vBowNock.set(0, 0, -0.18);
    const alignGuardString = (mesh: THREE.Mesh, tip: THREE.Vector3) => {
      _vBowMid.addVectors(tip, _vBowNock).multiplyScalar(0.5);
      mesh.position.copy(_vBowMid);
      _vDir.subVectors(_vBowNock, tip);
      const segLen = Math.max(0.01, _vDir.length());
      _vDir.divideScalar(segLen);
      _qAlign.setFromUnitVectors(_vUp, _vDir);
      mesh.quaternion.copy(_qAlign);
      const thick = 1.65 + recoil * 1.4;
      mesh.scale.set(thick, segLen, thick);
    };
    alignGuardString(reishiBow.stringUpper, reishiBow.topTipLocal);
    alignGuardString(reishiBow.stringLower, reishiBow.bottomTipLocal);

    // Flare the Hexagonal Quincy Blut Vene / Reishi Barrier Shield on the front of the bow!
    reishiBow.shieldGroup.visible = true;
    const shieldScale = (0.95 + recoil * 0.45 + bash * 0.25) * w;
    reishiBow.shieldGroup.scale.set(shieldScale, shieldScale * 1.15, 1);
    reishiBow.shieldGroup.rotation.z = timeSec * 1.8;
    reishiBow.shieldFaceMat.color.setHex(recoil > 0.35 ? 0xe0f8ff : 0x38bdf8);
    reishiBow.shieldFaceMat.opacity = 0.24 + recoil * 0.42 + bash * 0.16;
    reishiBow.shieldRimMat.color.setHex(recoil > 0.35 ? 0xffffff : 0x7dd3fc);
    reishiBow.shieldRimMat.opacity = 0.78 + recoil * 0.22;

    reishiBow.haloRing.rotation.z = -timeSec * 6.5;
    reishiBow.haloRing.scale.setScalar(1.35 + recoil * 0.55);
    reishiBow.coreMat.emissive.setHex(recoil > 0.35 ? 0xbae6fd : 0x0ea5e9);
    reishiBow.coreMat.emissiveIntensity = 2.1 + recoil * 1.8;
    reishiBow.auraMat.color.setHex(recoil > 0.35 ? 0xffffff : 0x38bdf8);
    reishiBow.auraMat.opacity = 0.55 + recoil * 0.38;

    updateBoneOverlay();
  };

  /**
   * Matrix / Equilibrium Dual-Pistol Gun-Kata Weave Layer:
   * Dynamically slips the torso laterally & ducks under incoming sword slashes or punches
   * while snapping pistol shoulders cleanly around the dodge plane to return fire!
   * Yields automatically during inverted flips/cartwheels so acrobatic clips stay 100% pure.
   */
  const applyGunKataWeavePose = (
    weavePhase: number,
    intensity: number,
    isFiring: boolean,
  ) => {
    const clampedInt = Math.max(0, Math.min(1, intensity));
    if (clampedInt <= 0.01) return;

    // Respect inverted acrobatics (upside-down jump fire, cartwheels, backflips)
    const hq = bones.Hips.quaternion;
    const hipsUpY = 1 - 2 * (hq.x * hq.x + hq.z * hq.z);
    const uprightFactor = Math.max(0, Math.min(1, (hipsUpY - 0.45) / 0.4));
    const w = clampedInt * uprightFactor;
    if (w <= 0.01) return;

    const slipSin = Math.sin(weavePhase);
    const duckCos = Math.abs(Math.sin(weavePhase));
    const leanBack = Math.max(0, Math.cos(weavePhase * 1.5)) * 0.42;

    // Lateral slip & low athletic bob out of the blade/fist centerline!
    bones.Hips.position.x += slipSin * 0.28 * w;
    bones.Hips.position.y -= duckCos * 0.14 * w;
    bones.Hips.position.z -= leanBack * 0.16 * w;

    const addLocalAxis = (bone: THREE.Group, axis: THREE.Vector3, rad: number) => {
      _qAimStep.setFromAxisAngle(axis, rad);
      bone.quaternion.premultiply(_qAimStep).normalize();
    };

    // Matrix torso slip-lean + counter-rotating head keeping ice-cold eye contact!
    addLocalAxis(bones.Spine, _vZAxis, -slipSin * 0.24 * w);
    addLocalAxis(bones.Spine, _vXAxis, -leanBack * 0.35 * w);
    addLocalAxis(bones.Spine1, _vZAxis, -slipSin * 0.22 * w);
    addLocalAxis(bones.Spine1, _vYAxis, slipSin * 0.28 * w);
    addLocalAxis(bones.Spine2, _vXAxis, -leanBack * 0.32 * w);
    addLocalAxis(bones.Neck, _vZAxis, slipSin * 0.22 * w);
    addLocalAxis(bones.Head, _vZAxis, slipSin * 0.2 * w);
    addLocalAxis(bones.Head, _vXAxis, leanBack * 0.42 * w);

    // Snap-extend the lead pistol shoulder cleanly past the slip to counter-fire!
    if (isFiring) {
      const fireArm = slipSin >= 0 ? bones.LeftArm : bones.RightArm;
      const offArm = slipSin >= 0 ? bones.RightArm : bones.LeftArm;
      addLocalAxis(fireArm, _vXAxis, -0.34 * w);
      addLocalAxis(offArm, _vYAxis, (slipSin >= 0 ? 0.28 : -0.28) * w);
    }

    root.updateMatrixWorld(true);
    updateBoneOverlay();
  };

  /**
   * Full 22-Bone Skeletal Shonen Defeat / Hit-Reaction & Knockout Choreography:
   * - progress < 0 (-1..0): Guard-broken open stagger right before the finisher connects
   * - 'shatterKneel': Shock recoil -> stumbling back -> dramatic one-knee slam & chest clutch
   * - 'knockbackSpin': Gut-punch C-fold -> airborne arched blowback -> floor bounce & side-sprawl KO
   * - 'skyLaunchDrop': Chin-snap sky rocket -> 360 deg apex back-somersault -> crater face-down slam
   */
  const applyDefeatReactionPose = (
    reaction: 'knockbackSpin' | 'skyLaunchDrop' | 'shatterKneel',
    progress: number,
    timeSec = 0,
  ) => {
    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    const mix = (a: number, b: number, t: number) => a + (b - a) * t;
    const smooth = (e0: number, e1: number, x: number) => {
      const u = clamp01((x - e0) / Math.max(1e-5, e1 - e0));
      return u * u * (3 - 2 * u);
    };
    const setBone = (bone: THREE.Group, rx: number, ry: number, rz: number, blend = 1.0) => {
      _eGuard.set(rx, ry, rz, 'XYZ');
      _qGuardTarget.setFromEuler(_eGuard);
      if (blend >= 0.999) {
        bone.quaternion.copy(_qGuardTarget);
      } else {
        bone.quaternion.slerp(_qGuardTarget, clamp01(blend));
      }
    };

    // Hide bow energy shield if loser was a Quincy whose guard just shattered
    reishiBow.shieldGroup.visible = false;

    // Pre-impact guard-break stagger (-1..0) so loser reels visibly before the decisive blow!
    if (progress < 0) {
      const s = clamp01(1 + progress); // 0 -> 1 approaching impact
      const wobble = Math.sin(timeSec * 18) * 0.08 * s;
      bones.Hips.position.set(wobble * 0.4, 0.89 - s * 0.04, -0.08 * s);
      setBone(bones.Hips, -0.14 * s, 0.16 * s, wobble, 0.85);
      setBone(bones.Spine, -0.12 * s, -0.1 * s, 0, 0.85);
      setBone(bones.Spine1, -0.14 * s, -0.08 * s, 0, 0.85);
      setBone(bones.Spine2, -0.12 * s, 0.06 * s, 0, 0.85);
      setBone(bones.Neck, -0.18 * s, 0, 0, 0.85);
      setBone(bones.Head, -0.22 * s, 0, wobble, 0.85);
      // Arms blown wide open out of guard!
      setBone(bones.LeftArm, -0.52, 0.18, 0.78 + s * 0.35, 0.85);
      setBone(bones.LeftForeArm, -0.75, 0, 0, 0.85);
      setBone(bones.RightArm, -0.46, -0.18, -0.72 - s * 0.35, 0.85);
      setBone(bones.RightForeArm, -0.68, 0, 0, 0.85);
      setBone(bones.LeftUpLeg, -0.34, 0.08, 0.12, 0.8);
      setBone(bones.LeftLeg, 0.56, 0, 0, 0.8);
      setBone(bones.RightUpLeg, 0.18, -0.08, -0.14, 0.8);
      setBone(bones.RightLeg, 0.42, 0, 0, 0.8);
      root.updateMatrixWorld(true);
      updateBoneOverlay();
      return;
    }

    const p = clamp01(progress);
    const breath = Math.sin(timeSec * 2.9) * 0.04;

    if (reaction === 'shatterKneel') {
      // Stage 1 (0..0.26): Shock recoil & backward stagger
      // Stage 2 (0.26..0.68): Front knee buckles, rear knee slams to floor, hand clutches chest
      // Stage 3 (0.68..1.00): Exhausted one-knee collapse with left palm braced on arena floor
      const shockT = smooth(0.0, 0.24, p);
      const kneelT = smooth(0.24, 0.68, p);
      const settleT = smooth(0.68, 1.0, p);
      const staggerBob = Math.sin(shockT * Math.PI * 2) * 0.06 * (1 - kneelT);

      const hipY = mix(0.92 + staggerBob, 0.44, kneelT) - settleT * 0.02 + breath * 0.15 * settleT;
      bones.Hips.position.set(0, hipY, -0.06 * shockT);

      const hipRx = mix(-0.22 * shockT, 0.16, kneelT);
      const hipRy = mix(-0.18 * shockT, 0.22, kneelT);
      setBone(bones.Hips, hipRx, hipRy, mix(0.08 * shockT, -0.06, kneelT));

      const spineRx = mix(-0.24 * shockT, 0.28 + settleT * 0.06 + breath * 0.35, kneelT);
      setBone(bones.Spine, spineRx, mix(0.12 * shockT, -0.14, kneelT), 0);
      setBone(bones.Spine1, spineRx * 0.95, mix(0.1 * shockT, -0.12, kneelT), 0);
      setBone(bones.Spine2, spineRx * 0.88 + breath * 0.6, mix(0.08 * shockT, -0.1, kneelT), 0);
      setBone(bones.Neck, mix(-0.28 * shockT, 0.26 + breath * 0.4, kneelT), 0, 0);
      setBone(bones.Head, mix(-0.36 * shockT, 0.48 + settleT * 0.12 + breath * 0.5, kneelT), mix(0.14 * shockT, -0.18, kneelT), 0);

      // Legs: Left foot planted forward, right knee dropped cleanly onto the dojo floor!
      setBone(bones.LeftUpLeg, mix(-0.28, -1.34, kneelT), mix(0.06, 0.18, kneelT), mix(0.08, 0.16, kneelT));
      setBone(bones.LeftLeg, mix(0.45, 1.38, kneelT), 0, 0);
      setBone(bones.LeftFoot, mix(0, -0.08, kneelT), 0, 0);

      setBone(bones.RightUpLeg, mix(0.18, 0.24, kneelT), mix(-0.08, -0.14, kneelT), mix(-0.1, -0.12, kneelT));
      setBone(bones.RightLeg, mix(0.32, 1.72, kneelT), 0, 0);
      setBone(bones.RightFoot, mix(0, 0.55, kneelT), 0, 0);

      // Left Arm reaches down to brace palm on the floor; Right Arm clutches wounded chest!
      setBone(bones.LeftShoulder, 0, 0, mix(-0.06, 0.12, kneelT));
      setBone(bones.LeftArm, mix(-0.42, -0.78, kneelT), mix(0.15, -0.12, kneelT), mix(0.75 * shockT, 0.18, kneelT));
      setBone(bones.LeftForeArm, mix(-0.65, -0.16, kneelT), 0, 0);

      setBone(bones.RightShoulder, 0, 0, mix(0.06, -0.12, kneelT));
      setBone(bones.RightArm, mix(-0.32, -0.82, kneelT), mix(-0.15, 0.62, kneelT), mix(-0.82 * shockT, 0.24, kneelT));
      setBone(bones.RightForeArm, mix(-0.55, -1.48, kneelT), 0, 0);
    } else if (reaction === 'knockbackSpin') {
      // Stage 1 (0..0.16): Violent gut-punch C-fold recoil
      // Stage 2 (0.16..0.58): Airborne horizontal blowback arc with arms/legs trailing
      // Stage 3 (0.58..0.78): Floor slam bounce & skid onto back/side
      // Stage 4 (0.78..1.00): Grounded exhausted side-sprawl KO (hips resting at y=0.15m!)
      const foldT = smooth(0.0, 0.16, p);
      const airT = smooth(0.16, 0.58, p);
      const landT = smooth(0.58, 0.78, p);
      const downT = smooth(0.78, 1.0, p);

      const bounceY = p >= 0.58 && p <= 0.78 ? Math.sin(((p - 0.58) / 0.2) * Math.PI) * 0.24 : 0;
      const hipY = mix(mix(0.96, 0.88, foldT), 0.15, landT) + bounceY;
      bones.Hips.position.set(0, hipY, 0);

      // Smoothly pitch hips from gut-fold (-0.42) -> flat on back (-1.50) with natural side roll!
      const hipRx = mix(mix(-0.1, -0.44, foldT), -1.5, smooth(0.14, 0.62, p));
      const hipRz = mix(0, 0.34, landT) + Math.sin(airT * Math.PI) * 0.28;
      const hipRy = mix(0, -0.18, landT);
      setBone(bones.Hips, hipRx, hipRy, hipRz);

      // Gut-fold curls forward hard at impact, opens into arched flight, then relaxes weakly on floor
      const foldCurve = foldT * (1 - smooth(0.18, 0.42, p));
      const archCurve = airT * (1 - landT);
      const spRx = foldCurve * 0.38 - archCurve * 0.14 + downT * (0.08 + breath * 0.4);
      setBone(bones.Spine, spRx, mix(0, 0.1, landT), 0);
      setBone(bones.Spine1, spRx * 1.05, 0, mix(0, -0.08, landT));
      setBone(bones.Spine2, spRx + breath * 0.5 * downT, 0, 0);
      setBone(bones.Neck, foldCurve * 0.32 - archCurve * 0.22 + downT * 0.12, mix(0, -0.22, landT), 0);
      setBone(bones.Head, foldCurve * 0.42 - archCurve * 0.32 + downT * 0.16, mix(0, -0.52, landT), mix(0, 0.18, landT));

      // Arms: blown wide during flight, then left arm sprawled on floor & right arm over stomach!
      setBone(
        bones.LeftArm,
        mix(mix(-0.78, -1.68, airT), -0.34, landT),
        mix(0, 0.18, landT),
        mix(mix(0.68, 0.92, airT), 1.18, landT),
      );
      setBone(bones.LeftForeArm, mix(mix(-0.85, -0.52, airT), -0.42, landT), 0, 0);

      setBone(
        bones.RightArm,
        mix(mix(-0.74, -1.52, airT), -0.62, landT),
        mix(0, 0.42, landT),
        mix(mix(-0.68, -0.88, airT), 0.18, landT),
      );
      setBone(bones.RightForeArm, mix(mix(-0.82, -0.58, airT), -1.24, landT), 0, 0);

      // Legs: knees yank up on gut punch, trail in flight, then settle with one knee bent up on floor!
      setBone(
        bones.LeftUpLeg,
        mix(mix(-0.92, -0.55, airT), -0.58, landT),
        mix(0, 0.14, landT),
        mix(0.12, 0.22, landT),
      );
      setBone(bones.LeftLeg, mix(mix(1.42, 0.98, airT), 1.08, landT), 0, 0);
      setBone(bones.LeftFoot, mix(0.35, 0.15, landT), 0, 0);

      setBone(
        bones.RightUpLeg,
        mix(mix(-0.72, -0.18, airT), -0.1, landT),
        mix(0, -0.12, landT),
        mix(-0.12, -0.22, landT),
      );
      setBone(bones.RightLeg, mix(mix(1.18, 0.52, airT), 0.28, landT), 0, 0);
      setBone(bones.RightFoot, mix(0.4, 0.25, landT), 0, 0);
    } else {
      // 'skyLaunchDrop': Chin-snap sky rocket -> full 360 deg apex back-somersault -> crater face-down slam!
      const launchT = smooth(0.0, 0.22, p);
      const tumbleT = smooth(0.22, 0.62, p);
      const slamT = smooth(0.62, 0.80, p);
      const sprawlT = smooth(0.80, 1.0, p);

      const bounceY = p >= 0.62 && p <= 0.8 ? Math.sin(((p - 0.62) / 0.18) * Math.PI) * 0.3 : 0;
      const hipY = mix(0.95, 0.14, slamT) + bounceY;
      bones.Hips.position.set(0, hipY, 0);

      // Full continuous backward somersault from -0.35 rad through -4.71 rad (which equals +1.57 rad face-down!)
      const hipRx = mix(-0.35 * launchT, -Math.PI * 1.5, tumbleT);
      const hipRz = mix(0, -0.18, slamT);
      setBone(bones.Hips, hipRx, 0, hipRz);

      const tuck = Math.sin(tumbleT * Math.PI);
      const spRx = mix(-0.22 * launchT, 0.16 * tuck, tumbleT) * (1 - slamT) + sprawlT * (-0.06 + breath * 0.35);
      setBone(bones.Spine, spRx, 0, 0);
      setBone(bones.Spine1, spRx, 0, 0);
      setBone(bones.Spine2, spRx - breath * 0.4 * sprawlT, 0, 0);
      setBone(bones.Neck, mix(-0.34 * launchT, -0.18, slamT), mix(0, 0.35, slamT), 0);
      setBone(bones.Head, mix(-0.56 * launchT, -0.26, slamT), mix(0, 0.78, slamT), mix(0, -0.18, slamT));

      // Arms flung skyward on uppercut, wheeling through flip, then sprawled out across crater floor!
      setBone(
        bones.LeftArm,
        mix(-2.15 * launchT - 0.2 * tuck, -2.28, slamT),
        0,
        mix(0.65 * launchT, 0.64, slamT),
      );
      setBone(bones.LeftForeArm, mix(-0.45 - 0.65 * tuck, -0.68, slamT), 0, 0);

      setBone(
        bones.RightArm,
        mix(-2.05 * launchT - 0.2 * tuck, -1.18, slamT),
        0,
        mix(-0.65 * launchT, -0.94, slamT),
      );
      setBone(bones.RightForeArm, mix(-0.48 - 0.65 * tuck, -0.58, slamT), 0, 0);

      // Legs trail under launch, tuck at somersault apex, then sprawl flat face-down in crater!
      setBone(bones.LeftUpLeg, mix(0.22 * launchT - 0.85 * tuck, 0.08, slamT), 0, mix(0.1, 0.24, slamT));
      setBone(bones.LeftLeg, mix(0.48 + 0.95 * tuck, 0.38, slamT), 0, 0);
      setBone(bones.LeftFoot, mix(0.45, 0.55, slamT), 0, 0);

      setBone(bones.RightUpLeg, mix(0.16 * launchT - 0.65 * tuck, -0.16, slamT), 0, mix(-0.1, -0.22, slamT));
      setBone(bones.RightLeg, mix(0.56 + 0.85 * tuck, 0.72, slamT), 0, 0);
      setBone(bones.RightFoot, mix(0.45, 0.52, slamT), 0, 0);
    }

    root.updateMatrixWorld(true);
    updateBoneOverlay();
  };

  // Ghost Speed-Clone Mode: swap all mesh materials to one lightweight additive hologram material!
  let ghostMat: THREE.MeshBasicMaterial | null = null;
  if (isGhost) {
    ghostMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposables.push(ghostMat);
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = false;
        m.receiveShadow = false;
        if (m !== trailLine) {
          m.material = ghostMat!;
        }
      }
    });
    trailLine.visible = false;
    reachMarker.visible = false;
    boneOverlayGroup.visible = false;
    root.visible = false;
  }

  const setGhostAppearance = (colorHex: number, opacity: number) => {
    if (!ghostMat) return;
    if (opacity <= 0.015) {
      root.visible = false;
      return;
    }
    root.visible = true;
    ghostMat.color.setHex(colorHex);
    ghostMat.opacity = Math.max(0, Math.min(0.75, opacity));
  };

  const dispose = () => {
    for (const d of disposables) d.dispose();
  };

  void COMBAT_BONE_MAP;

  return {
    root,
    bones,
    boneOverlayGroup,
    trailLine,
    reachMarker,
    applySolvedFrame,
    setBoneOverlayMode,
    setSwordMode,
    setBowMode,
    setPistolsMode,
    setSwordIKHandleVisible,
    getSwordTipWorld,
    getBowReleaseOriginWorld,
    getPistolMuzzleWorld,
    updateBowChargeState,
    updateDualPistolsState,
    applyProceduralAimTarget,
    applyBowShieldParryPose,
    applyGunKataWeavePose,
    applyDefeatReactionPose,
    setGhostAppearance,
    resetTrail,
    dispose,
  };
}
