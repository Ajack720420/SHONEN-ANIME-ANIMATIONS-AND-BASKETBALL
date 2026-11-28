import * as THREE from 'three';
import { evaluateClipPose } from '../animation/clips';
import {
  AnimationClipSpec,
  BONE_DEFS,
  BoneName,
  EvaluatedPose,
  TuningOptions,
  ViewportOptions,
} from '../animation/rigSpec';
import { ProceduralTextureSet } from './textures';

export interface DefenderRigInstance {
  /** Root container of the 22-bone articulated player (exported to GLB) */
  exportRoot: THREE.Group;
  /** Full scene container including visualizers (bones overlay, motion trail, hitbox) */
  container: THREE.Group;
  bones: Record<BoneName, THREE.Group>;
  applyPose: (
    pose: EvaluatedPose,
    clip: AnimationClipSpec,
    tuning: TuningOptions,
    viewOpts: ViewportOptions,
    normalizedTime?: number,
  ) => void;
  rebuildTrail: (clip: AnimationClipSpec, tuning: TuningOptions) => void;
  getRootWorldPos: (out: THREE.Vector3) => THREE.Vector3;
  dispose: () => void;
}

interface BoneOverlayLink {
  mesh: THREE.Mesh;
  startBone: THREE.Group;
  endBone: THREE.Group | null;
  tipOffset: THREE.Vector3 | null;
  isActiveChain: boolean;
}

// Module-scope reusable math objects (zero GC in render loop)
const _vStart = new THREE.Vector3();
const _vEnd = new THREE.Vector3();
const _vDir = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _qAlign = new THREE.Quaternion();
const _vHandWorld = new THREE.Vector3();

/**
 * Builds the 22-bone articulated NBA wing defender with sculpted multi-part athletic
 * anatomy, Blender-style Octahedral bone overlay, hand motion-arc trail, and game hitbox.
 */
export function buildDefenderRig(textures: ProceduralTextureSet): DefenderRigInstance {
  const container = new THREE.Group();
  container.name = 'DefenderStudioRig';

  const exportRoot = new THREE.Group();
  exportRoot.name = 'NBA_Defender_Rig';
  container.add(exportRoot);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Calibrated PBR Material Palette (distinct roughness/metalness per surface)
  const skinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7b4c32,
      roughness: 0.56,
      metalness: 0.04,
    }),
  );
  const jerseyMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.jerseyAlbedo,
      roughness: 0.84,
      metalness: 0.03,
    }),
  );
  const shortsMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x151a25,
      roughness: 0.82,
      metalness: 0.04,
    }),
  );
  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.42,
      metalness: 0.14,
    }),
  );
  const sleeveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x111319,
      roughness: 0.68,
      metalness: 0.08,
    }),
  );
  const sockMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xeceef2,
      roughness: 0.88,
      metalness: 0.0,
    }),
  );
  const sneakerUpperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e2433,
      roughness: 0.34,
      metalness: 0.18,
    }),
  );
  const sneakerSoleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4f4f5,
      roughness: 0.88,
      metalness: 0.02,
    }),
  );
  const hairMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x141214,
      roughness: 0.92,
      metalness: 0.0,
    }),
  );

  // 1. Create exact 22-bone hierarchy matching BONE_DEFS
  const bones = {} as Record<BoneName, THREE.Group>;
  for (const def of BONE_DEFS) {
    const g = new THREE.Group();
    g.name = def.name;
    g.position.set(def.offset[0], def.offset[1], def.offset[2]);
    g.rotation.order = 'XYZ';
    bones[def.name] = g;
  }

  for (const def of BONE_DEFS) {
    if (def.parent === null) {
      exportRoot.add(bones[def.name]);
    } else {
      bones[def.parent].add(bones[def.name]);
    }
  }

  const bodyMeshes: THREE.Mesh[] = [];
  const addPart = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    pos: [number, number, number],
    rot: [number, number, number] = [0, 0, 0],
    scale: [number, number, number] = [1, 1, 1],
  ) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    bodyMeshes.push(mesh);
    return mesh;
  };

  // 2. Sculpted Multi-Part NBA Wing Defender Anatomy
  // Pelvis & Athletic Basketball Shorts Waistband
  addPart(
    bones.Hips,
    trackGeo(new THREE.CylinderGeometry(0.162, 0.175, 0.19, 18)),
    shortsMat,
    [0, 0.01, 0],
    [0, 0, 0],
    [1.06, 1, 0.78],
  );
  // Orange waistband stripe
  addPart(
    bones.Hips,
    trackGeo(new THREE.CylinderGeometry(0.166, 0.166, 0.036, 18)),
    trimMat,
    [0, 0.095, 0],
    [0, 0, 0],
    [1.06, 1, 0.79],
  );

  // Lower & Mid Torso (Jersey)
  addPart(
    bones.Spine,
    trackGeo(new THREE.CylinderGeometry(0.166, 0.156, 0.19, 18)),
    jerseyMat,
    [0, 0.08, 0],
    [0, Math.PI / 2, 0],
    [0.78, 1, 1.05],
  );
  addPart(
    bones.Spine1,
    trackGeo(new THREE.CylinderGeometry(0.186, 0.166, 0.21, 20)),
    jerseyMat,
    [0, 0.09, 0],
    [0, Math.PI / 2, 0],
    [0.8, 1, 1.08],
  );
  // Broad Athletic Chest & Ribcage (Spine2)
  addPart(
    bones.Spine2,
    trackGeo(new THREE.CylinderGeometry(0.198, 0.182, 0.22, 20)),
    jerseyMat,
    [0, 0.085, 0],
    [0, Math.PI / 2, 0],
    [0.78, 1, 1.12],
  );
  // Collar & Shoulder Trim
  addPart(
    bones.Spine2,
    trackGeo(new THREE.TorusGeometry(0.088, 0.014, 10, 22)),
    trimMat,
    [0, 0.175, 0.01],
    [Math.PI / 2 + 0.15, 0, 0],
  );
  // Trapezius / Upper Back Sculpt
  addPart(
    bones.Spine2,
    trackGeo(new THREE.CapsuleGeometry(0.068, 0.22, 8, 14)),
    skinMat,
    [0, 0.155, -0.01],
    [0, 0, Math.PI / 2],
    [1, 1, 0.85],
  );

  // Neck & Head + Athletic Headband
  addPart(
    bones.Neck,
    trackGeo(new THREE.CylinderGeometry(0.056, 0.066, 0.12, 14)),
    skinMat,
    [0, 0.05, 0],
  );
  // Cranium + Jaw
  addPart(
    bones.Head,
    trackGeo(new THREE.SphereGeometry(0.102, 18, 16)),
    skinMat,
    [0, 0.105, 0.01],
    [0, 0, 0],
    [0.92, 1.12, 1.0],
  );
  // Subtle brow & nose bridge so facing direction reads crisply from every angle
  addPart(
    bones.Head,
    trackGeo(new THREE.BoxGeometry(0.032, 0.044, 0.035)),
    skinMat,
    [0, 0.095, 0.105],
    [-0.12, 0, 0],
  );
  // Hair fade cap
  addPart(
    bones.Head,
    trackGeo(new THREE.SphereGeometry(0.104, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56)),
    hairMat,
    [0, 0.12, -0.002],
    [-0.18, 0, 0],
    [0.94, 1.08, 1.02],
  );
  // Signature NBA Headband
  addPart(
    bones.Head,
    trackGeo(new THREE.TorusGeometry(0.098, 0.016, 10, 24)),
    trimMat,
    [0, 0.145, 0.008],
    [Math.PI / 2 - 0.14, 0, 0],
    [0.95, 1.03, 1.0],
  );

  // Arms Builder (Left = bare athletic skin + wristband; Right = NBA compression shooting sleeve)
  const buildArm = (side: 'Left' | 'Right') => {
    const isRight = side === 'Right';
    const shoulder = bones[`${side}Shoulder`];
    const arm = bones[`${side}Arm`];
    const foreArm = bones[`${side}ForeArm`];
    const hand = bones[`${side}Hand`];
    const dirX = side === 'Left' ? 1 : -1;

    // Clavicle / Shoulder cap
    addPart(
      shoulder,
      trackGeo(new THREE.CapsuleGeometry(0.054, 0.1, 8, 12)),
      skinMat,
      [dirX * 0.08, 0, 0],
      [0, 0, Math.PI / 2],
    );

    // Sculpted Deltoid cap
    addPart(
      arm,
      trackGeo(new THREE.SphereGeometry(0.068, 14, 12)),
      skinMat,
      [0, -0.015, 0],
      [0, 0, 0],
      [1.04, 1.12, 0.96],
    );

    // Upper Arm (Bicep / Tricep)
    addPart(
      arm,
      trackGeo(new THREE.CapsuleGeometry(0.052, 0.22, 8, 14)),
      isRight ? sleeveMat : skinMat,
      [0, -0.16, 0],
      [0, 0, 0],
      [0.96, 1, 1.05],
    );
    if (isRight) {
      // Sleeve upper band accent
      addPart(
        arm,
        trackGeo(new THREE.TorusGeometry(0.053, 0.006, 8, 18)),
        trimMat,
        [0, -0.065, 0],
        [Math.PI / 2, 0, 0],
      );
    }

    // Elbow & Sculpted Forearm
    addPart(
      foreArm,
      trackGeo(new THREE.SphereGeometry(0.045, 12, 10)),
      isRight ? sleeveMat : skinMat,
      [0, 0, 0],
    );
    addPart(
      foreArm,
      trackGeo(new THREE.CylinderGeometry(0.046, 0.034, 0.26, 14)),
      isRight ? sleeveMat : skinMat,
      [0, -0.14, 0],
    );
    // Athletic wristband on opposite arm
    if (!isRight) {
      addPart(
        foreArm,
        trackGeo(new THREE.CylinderGeometry(0.039, 0.037, 0.055, 14)),
        trimMat,
        [0, -0.245, 0],
      );
    }

    // Open Splayed Athletic Hand (Palm + 4 Finger Blades + Opposable Thumb)
    addPart(
      hand,
      trackGeo(new THREE.BoxGeometry(0.088, 0.095, 0.028)),
      skinMat,
      [0, -0.055, 0],
    );
    // Splayed fingers for readable block swats & steal pokes
    const fingerOffsets = [-0.034, -0.011, 0.012, 0.034];
    const fingerLengths = [0.072, 0.084, 0.08, 0.064];
    fingerOffsets.forEach((fx, idx) => {
      addPart(
        hand,
        trackGeo(new THREE.CapsuleGeometry(0.0085, fingerLengths[idx], 4, 8)),
        skinMat,
        [fx, -0.132 - (fingerLengths[idx] - 0.07) * 0.4, 0.004],
        [0.08, 0, fx * 2.2],
      );
    });
    // Thumb
    addPart(
      hand,
      trackGeo(new THREE.CapsuleGeometry(0.01, 0.052, 4, 8)),
      skinMat,
      [-dirX * 0.056, -0.068, 0.018],
      [0.2, 0, -dirX * 0.65],
    );
  };

  buildArm('Left');
  buildArm('Right');

  // Legs Builder (Athletic Shorts Leg + Quad + Knee Sleeve on Left + Calf + Crew Sock + Multi-Part High-Top Sneaker)
  const buildLeg = (side: 'Left' | 'Right') => {
    const isLeft = side === 'Left';
    const upLeg = bones[`${side}UpLeg`];
    const leg = bones[`${side}Leg`];
    const foot = bones[`${side}Foot`];
    const toe = bones[`${side}ToeBase`];
    const dirX = isLeft ? 1 : -1;

    // Basketball shorts hem flaring around upper thigh
    addPart(
      upLeg,
      trackGeo(new THREE.CylinderGeometry(0.118, 0.106, 0.28, 16)),
      shortsMat,
      [0, -0.12, 0],
    );
    // Shorts side orange stripe
    addPart(
      upLeg,
      trackGeo(new THREE.BoxGeometry(0.018, 0.27, 0.04)),
      trimMat,
      [dirX * 0.108, -0.12, 0],
    );

    // Muscular lower quad
    addPart(
      upLeg,
      trackGeo(new THREE.CylinderGeometry(0.084, 0.066, 0.24, 16)),
      skinMat,
      [0, -0.34, 0],
    );

    // Knee joint + Hex Compression Sleeve on Left Knee
    addPart(
      leg,
      trackGeo(new THREE.SphereGeometry(0.064, 14, 12)),
      isLeft ? sleeveMat : skinMat,
      [0, 0, 0.006],
    );
    if (isLeft) {
      addPart(
        leg,
        trackGeo(new THREE.CylinderGeometry(0.069, 0.063, 0.16, 14)),
        sleeveMat,
        [0, -0.02, 0],
      );
    }

    // Sculpted Calf
    addPart(
      leg,
      trackGeo(new THREE.CylinderGeometry(0.062, 0.044, 0.28, 14)),
      skinMat,
      [0, -0.17, -0.006],
    );
    // Ribbed NBA Crew Sock
    addPart(
      leg,
      trackGeo(new THREE.CylinderGeometry(0.05, 0.045, 0.16, 14)),
      sockMat,
      [0, -0.36, 0],
    );
    addPart(
      leg,
      trackGeo(new THREE.TorusGeometry(0.049, 0.006, 8, 18)),
      trimMat,
      [0, -0.305, 0],
      [Math.PI / 2, 0, 0],
    );

    // Composite High-Top Basketball Sneaker (Ankle Collar + Upper + Sculpted Midsole + Outsole flush at y = -0.08 relative to Foot)
    addPart(
      foot,
      trackGeo(new THREE.CylinderGeometry(0.056, 0.06, 0.085, 14)),
      sneakerUpperMat,
      [0, -0.015, 0.01],
    );
    addPart(
      foot,
      trackGeo(new THREE.BoxGeometry(0.106, 0.068, 0.21)),
      sneakerUpperMat,
      [0, -0.042, 0.06],
    );
    // Cushioned White Midsole
    addPart(
      foot,
      trackGeo(new THREE.BoxGeometry(0.114, 0.028, 0.23)),
      sneakerSoleMat,
      [0, -0.064, 0.065],
    );
    // Orange Traction Heel Accent
    addPart(
      foot,
      trackGeo(new THREE.BoxGeometry(0.116, 0.012, 0.09)),
      trimMat,
      [0, -0.074, -0.005],
    );

    // Forefoot Toe-Box attached to ToeBase bone
    addPart(
      toe,
      trackGeo(new THREE.BoxGeometry(0.104, 0.044, 0.105)),
      sneakerUpperMat,
      [0, 0.028, 0.042],
    );
    addPart(
      toe,
      trackGeo(new THREE.BoxGeometry(0.112, 0.022, 0.112)),
      sneakerSoleMat,
      [0, 0.011, 0.045],
    );
  };

  buildLeg('Left');
  buildLeg('Right');

  // 3. Blender-Style Octahedral Armature Overlay (Toggled live by user)
  const boneOverlayGroup = new THREE.Group();
  boneOverlayGroup.name = 'BlenderOctahedralOverlay';
  container.add(boneOverlayGroup);

  const boneMatStd = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: false,
      transparent: true,
      opacity: 0.78,
      depthTest: true,
    }),
  );
  const boneMatActive = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf97316,
      wireframe: false,
      transparent: true,
      opacity: 0.92,
      depthTest: true,
    }),
  );
  const jointMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.9,
      depthTest: true,
    }),
  );

  // Build canonical tapered octahedron from y=0 to y=1
  const octGeo = trackGeo(new THREE.OctahedronGeometry(0.09, 0));
  const posAttr = octGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    if (y > 0.05) {
      posAttr.setY(i, 1.0);
    } else if (y < -0.05) {
      posAttr.setY(i, 0.0);
    } else {
      posAttr.setY(i, 0.22);
    }
  }
  octGeo.computeVertexNormals();

  const jointSphereGeo = trackGeo(new THREE.SphereGeometry(0.022, 10, 8));
  const boneLinks: BoneOverlayLink[] = [];
  const jointDots: { mesh: THREE.Mesh; bone: THREE.Group }[] = [];

  const childrenMap: Record<string, BoneName[]> = {};
  for (const def of BONE_DEFS) {
    if (def.parent) {
      if (!childrenMap[def.parent]) childrenMap[def.parent] = [];
      childrenMap[def.parent].push(def.name);
    }
  }

  for (const def of BONE_DEFS) {
    const jDot = new THREE.Mesh(jointSphereGeo, jointMat);
    jDot.renderOrder = 11;
    boneOverlayGroup.add(jDot);
    jointDots.push({ mesh: jDot, bone: bones[def.name] });

    const kids = childrenMap[def.name] ?? [];
    if (kids.length === 0 && def.tipOffset) {
      const m = new THREE.Mesh(octGeo, boneMatStd);
      m.renderOrder = 10;
      boneOverlayGroup.add(m);
      boneLinks.push({
        mesh: m,
        startBone: bones[def.name],
        endBone: null,
        tipOffset: new THREE.Vector3(def.tipOffset[0], def.tipOffset[1], def.tipOffset[2]),
        isActiveChain: def.name === 'RightHand' || def.name === 'LeftHand',
      });
    } else {
      for (const kid of kids) {
        const isArmChain =
          kid.includes('Arm') || kid.includes('Hand') || kid.includes('Shoulder');
        const m = new THREE.Mesh(octGeo, isArmChain ? boneMatActive : boneMatStd);
        m.renderOrder = 10;
        boneOverlayGroup.add(m);
        boneLinks.push({
          mesh: m,
          startBone: bones[def.name],
          endBone: bones[kid],
          tipOffset: null,
          isActiveChain: isArmChain,
        });
      }
    }
  }

  // 4. Hand Motion Arc Trail (pre-allocated line + contact peak marker)
  const TRAIL_SAMPLES = 72;
  const trailPositions = new Float32Array(TRAIL_SAMPLES * 3);
  const trailColors = new Float32Array(TRAIL_SAMPLES * 3);
  const trailGeo = trackGeo(new THREE.BufferGeometry());
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));
  const trailMat = trackMat(
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      linewidth: 2,
    }),
  );
  const trailLine = new THREE.Line(trailGeo, trailMat);
  trailLine.frustumCulled = false;
  container.add(trailLine);

  // Peak Impact Ring along trail
  const peakRingGeo = trackGeo(new THREE.RingGeometry(0.11, 0.145, 24));
  const peakRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf97316,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }),
  );
  const peakRing = new THREE.Mesh(peakRingGeo, peakRingMat);
  container.add(peakRing);

  // 5. Game-Engine Contact Hitbox Sphere (Active Hand Window Visualizer)
  const hitboxGroup = new THREE.Group();
  const hitboxCoreGeo = trackGeo(new THREE.SphereGeometry(0.24, 18, 14));
  const hitboxCoreMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    }),
  );
  const hitboxWireMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfb923c,
      wireframe: true,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    }),
  );
  hitboxGroup.add(new THREE.Mesh(hitboxCoreGeo, hitboxCoreMat));
  hitboxGroup.add(new THREE.Mesh(hitboxCoreGeo, hitboxWireMat));
  hitboxGroup.visible = false;
  container.add(hitboxGroup);

  // 6. Crisp Impact Burst Ring at exact ball contact moment
  const impactRingGeo = trackGeo(new THREE.RingGeometry(0.16, 0.22, 28));
  const impactRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfb923c,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    }),
  );
  const impactRing = new THREE.Mesh(impactRingGeo, impactRingMat);
  impactRing.visible = false;
  container.add(impactRing);

  function setPoseImmediate(pose: EvaluatedPose) {
    bones.Hips.position.set(pose.rootPos[0], pose.rootPos[1], pose.rootPos[2]);
    for (let i = 0; i < BONE_DEFS.length; i++) {
      const name = BONE_DEFS[i].name;
      const r = pose.rotations[name];
      bones[name].rotation.set(r[0], r[1], r[2], 'XYZ');
    }
    exportRoot.updateMatrixWorld(true);
  }

  function rebuildTrail(clip: AnimationClipSpec, tuning: TuningOptions) {
    const activeHandName: BoneName = tuning.mirror
      ? clip.activeHand === 'RightHand'
        ? 'LeftHand'
        : 'RightHand'
      : clip.activeHand;
    const handBone = bones[activeHandName];

    const posArr = trailGeo.attributes.position as THREE.BufferAttribute;
    const colArr = trailGeo.attributes.color as THREE.BufferAttribute;

    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      const t = i / (TRAIL_SAMPLES - 1);
      const p = evaluateClipPose(clip, t, tuning);
      if (clip.category === 'dribble') {
        posArr.setXYZ(i, p.ballPos[0], p.ballPos[1], p.ballPos[2]);
      } else {
        setPoseImmediate(p);
        handBone.getWorldPosition(_vHandWorld);
        _vHandWorld.y -= 0.04;
        posArr.setXYZ(i, _vHandWorld.x, _vHandWorld.y, _vHandWorld.z);
      }

      if (t >= clip.contactWindow[0] && t <= clip.contactWindow[1]) {
        colArr.setXYZ(i, 1.0, 0.48, 0.1);
      } else if (t < clip.contactWindow[0]) {
        colArr.setXYZ(i, 0.25, 0.72, 0.96);
      } else {
        colArr.setXYZ(i, 0.55, 0.58, 0.68);
      }
    }
    posArr.needsUpdate = true;
    colArr.needsUpdate = true;

    const peakPose = evaluateClipPose(clip, clip.peakTime, tuning);
    if (clip.category === 'dribble') {
      peakRing.position.set(peakPose.ballPos[0], peakPose.ballPos[1], peakPose.ballPos[2]);
      peakRing.lookAt(peakPose.ballPos[0], peakPose.ballPos[1] + 1, peakPose.ballPos[2]);
    } else {
      setPoseImmediate(peakPose);
      handBone.getWorldPosition(_vHandWorld);
      peakRing.position.copy(_vHandWorld);
      peakRing.lookAt(_vHandWorld.x, _vHandWorld.y, _vHandWorld.z + 1);
    }
  }

  function applyPose(
    pose: EvaluatedPose,
    clip: AnimationClipSpec,
    tuning: TuningOptions,
    viewOpts: ViewportOptions,
    normalizedTime?: number,
  ) {
    setPoseImmediate(pose);

    const xray = viewOpts.showBones && viewOpts.xrayBones;
    for (let i = 0; i < bodyMeshes.length; i++) {
      bodyMeshes[i].visible = !xray;
    }

    boneOverlayGroup.visible = viewOpts.showBones;
    if (viewOpts.showBones) {
      boneMatStd.depthTest = !viewOpts.xrayBones;
      boneMatActive.depthTest = !viewOpts.xrayBones;
      jointMat.depthTest = !viewOpts.xrayBones;

      for (let i = 0; i < jointDots.length; i++) {
        jointDots[i].bone.getWorldPosition(_vStart);
        jointDots[i].mesh.position.copy(_vStart);
      }

      for (let i = 0; i < boneLinks.length; i++) {
        const link = boneLinks[i];
        link.startBone.getWorldPosition(_vStart);
        if (link.endBone) {
          link.endBone.getWorldPosition(_vEnd);
        } else if (link.tipOffset) {
          _vEnd.copy(link.tipOffset).applyMatrix4(link.startBone.matrixWorld);
        }

        _vDir.subVectors(_vEnd, _vStart);
        const len = _vDir.length();
        if (len > 0.002) {
          link.mesh.visible = true;
          link.mesh.position.copy(_vStart);
          _vDir.divideScalar(len);
          _qAlign.setFromUnitVectors(_vUp, _vDir);
          link.mesh.quaternion.copy(_qAlign);
          const thickness = Math.min(0.45, Math.max(0.18, len * 0.9));
          link.mesh.scale.set(thickness, len, thickness);
        } else {
          link.mesh.visible = false;
        }
      }
    }

    trailLine.visible = viewOpts.showTrail;
    peakRing.visible = viewOpts.showTrail;

    const activeHandName: BoneName = tuning.mirror
      ? clip.activeHand === 'RightHand'
        ? 'LeftHand'
        : 'RightHand'
      : clip.activeHand;

    if (viewOpts.showHitbox && pose.inContactWindow) {
      hitboxGroup.visible = true;
      bones[activeHandName].getWorldPosition(_vHandWorld);
      hitboxGroup.position.copy(_vHandWorld);
    } else {
      hitboxGroup.visible = false;
    }

    // Crisp impact shockwave ring at exact ball rejection / steal contact peak
    const tVal = normalizedTime ?? 0;
    const sincePeak = tVal - clip.peakTime;
    if (viewOpts.showHitbox && sincePeak >= 0 && sincePeak < 0.16) {
      const progress = sincePeak / 0.16;
      impactRing.visible = true;
      impactRing.position.copy(peakRing.position);
      const scale = 0.75 + progress * 2.2;
      impactRing.scale.set(scale, scale, 1);
      impactRingMat.opacity = (1 - progress) * 0.75;
    } else {
      impactRing.visible = false;
    }
  }

  function getRootWorldPos(out: THREE.Vector3): THREE.Vector3 {
    bones.Hips.getWorldPosition(out);
    return out;
  }

  return {
    exportRoot,
    container,
    bones,
    applyPose,
    rebuildTrail,
    getRootWorldPos,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
