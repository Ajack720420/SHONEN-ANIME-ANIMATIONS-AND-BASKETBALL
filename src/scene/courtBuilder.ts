import * as THREE from 'three';
import { ProceduralTextureSet } from './textures';

export interface FootworkStepMarkerInput {
  stepNumber: 0 | 1 | 2;
  t: number;
  x: number;
  z: number;
}

export type GhostContextMode = 'off' | 'layup' | 'dunk' | 'dribble' | 'jumpshot';

export interface CourtRigScene {
  group: THREE.Group;
  hoopGroup: THREE.Group;
  ballMesh: THREE.Mesh;
  ballShadow: THREE.Mesh;
  playerShadow: THREE.Mesh;
  updateTrailingGhost: (
    mode: GhostContextMode,
    driverRootPos: THREE.Vector3,
    t: number,
    peakTime: number,
    mirror: boolean,
    clipId: string,
  ) => void;
  updateDribbleRipple: (visible: boolean, ballPos: [number, number, number]) => void;
  updateFootworkMarkers: (
    visible: boolean,
    steps: FootworkStepMarkerInput[],
    currentTime: number,
  ) => void;
  dispose: () => void;
}

/**
 * Constructs an NBA practice/arena half-court hardwood stage, authentic composite
 * hoop stanchion (positioned so the rim sits at z = +1.33m, y = 3.05m directly over
 * the painted restricted arc), and the pebbled-leather reference basketball.
 */
export function buildCourtEnvironment(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): CourtRigScene {
  const group = new THREE.Group();
  group.name = 'CourtEnvironment';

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

  // 1. Extended championship arena apron floor so horizon fog blends with energetic stadium depth
  const arenaFloorGeo = trackGeo(new THREE.CircleGeometry(38, 48));
  const arenaFloorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1b2842,
      roughness: 0.78,
      metalness: 0.08,
    }),
  );
  const arenaFloor = new THREE.Mesh(arenaFloorGeo, arenaFloorMat);
  arenaFloor.rotation.x = -Math.PI / 2;
  arenaFloor.position.y = -0.025;
  arenaFloor.receiveShadow = true;
  group.add(arenaFloor);

  // 2. NBA Maple Hardwood Court Plane (14m x 14m)
  // Baseline sits at z = +2.55m, restricted arc center sits at z = +1.33m
  const courtGeo = trackGeo(new THREE.PlaneGeometry(14, 14));
  const courtMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: textures.courtAlbedo,
      roughnessMap: textures.courtRoughness,
      roughness: 0.4,
      metalness: 0.04,
      clearcoat: 0.52,
      clearcoatRoughness: 0.22,
    }),
  );
  const courtMesh = new THREE.Mesh(courtGeo, courtMat);
  courtMesh.rotation.x = -Math.PI / 2;
  courtMesh.rotation.z = Math.PI; // Places baseline at +Z
  courtMesh.position.set(0, 0, -3.05);
  courtMesh.receiveShadow = true;
  group.add(courtMesh);

  // Championship baseline trim frame along the court edge
  const trimGeo = trackGeo(new THREE.BoxGeometry(14.1, 0.03, 0.16));
  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc2410c,
      roughness: 0.42,
      metalness: 0.28,
    }),
  );
  const trim = new THREE.Mesh(trimGeo, trimMat);
  trim.position.set(0, 0.015, 3.98);
  group.add(trim);

  // 3. Composite NBA Hoop Stanchion (7+ distinct parts, grounded flush at y = 0)
  const hoopGroup = new THREE.Group();
  hoopGroup.name = 'NBAHoopStanchion';
  // Rim center: (0, 3.05, 1.33) | Backboard plane: z = 1.70
  const padMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1c2944,
      roughness: 0.68,
      metalness: 0.12,
    }),
  );
  const steelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.34,
      metalness: 0.72,
    }),
  );
  const accentOrangeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.32,
      metalness: 0.48,
    }),
  );
  const whiteLineMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4f4f5,
      roughness: 0.35,
      metalness: 0.1,
    }),
  );

  // Heavy padded stanchion base sitting behind baseline (z = 3.25m)
  const baseGeo = trackGeo(new THREE.BoxGeometry(0.95, 1.55, 1.25));
  const baseMesh = new THREE.Mesh(baseGeo, padMat);
  baseMesh.position.set(0, 0.775, 3.35);
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  hoopGroup.add(baseMesh);

  // Stanchion front safety bumper stripe
  const stripeGeo = trackGeo(new THREE.BoxGeometry(0.97, 0.14, 0.06));
  const stripeMesh = new THREE.Mesh(stripeGeo, accentOrangeMat);
  stripeMesh.position.set(0, 1.18, 2.73);
  hoopGroup.add(stripeMesh);

  // Vertical mast column
  const mastGeo = trackGeo(new THREE.BoxGeometry(0.28, 2.0, 0.28));
  const mastMesh = new THREE.Mesh(mastGeo, steelMat);
  mastMesh.position.set(0, 2.45, 3.1);
  mastMesh.castShadow = true;
  hoopGroup.add(mastMesh);

  // Cantilevered boom arm extending to backboard
  const boomGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.24, 1.48));
  const boomMesh = new THREE.Mesh(boomGeo, steelMat);
  boomMesh.position.set(0, 3.36, 2.42);
  boomMesh.castShadow = true;
  hoopGroup.add(boomMesh);

  // Padded collar on boom arm
  const boomPadGeo = trackGeo(new THREE.BoxGeometry(0.27, 0.29, 0.88));
  const boomPad = new THREE.Mesh(boomPadGeo, padMat);
  boomPad.position.set(0, 3.36, 2.66);
  hoopGroup.add(boomPad);

  // Tempered glass backboard (NBA regulation 1.83m x 1.07m)
  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      roughness: 0.08,
      metalness: 0.05,
      transmission: isSoftwareGl ? 0 : 0.78,
      transparent: true,
      opacity: isSoftwareGl ? 0.28 : 0.92,
      ior: 1.52,
      thickness: 0.04,
      depthWrite: false,
    }),
  );
  const glassGeo = trackGeo(new THREE.BoxGeometry(1.83, 1.07, 0.035));
  const glassMesh = new THREE.Mesh(glassGeo, glassMat);
  glassMesh.position.set(0, 3.43, 1.70);
  glassMesh.renderOrder = 2;
  hoopGroup.add(glassMesh);

  // Metallic backboard perimeter frame (4 bars)
  const frameDepth = 0.055;
  const topBarGeo = trackGeo(new THREE.BoxGeometry(1.89, 0.05, frameDepth));
  const topBar = new THREE.Mesh(topBarGeo, steelMat);
  topBar.position.set(0, 3.965, 1.70);
  hoopGroup.add(topBar);

  const botBar = new THREE.Mesh(topBarGeo, padMat);
  botBar.position.set(0, 2.895, 1.70);
  hoopGroup.add(botBar);

  const sideBarGeo = trackGeo(new THREE.BoxGeometry(0.05, 1.09, frameDepth));
  const leftBar = new THREE.Mesh(sideBarGeo, steelMat);
  leftBar.position.set(-0.92, 3.43, 1.70);
  hoopGroup.add(leftBar);

  const rightBar = new THREE.Mesh(sideBarGeo, steelMat);
  rightBar.position.set(0.92, 3.43, 1.70);
  hoopGroup.add(rightBar);

  // Crisp white NBA shooter's square on front of glass (offset slightly to avoid Z-fighting)
  const sqThick = 0.032;
  const sqZ = 1.678;
  const sqTopGeo = trackGeo(new THREE.BoxGeometry(0.61, sqThick, 0.01));
  const sqTop = new THREE.Mesh(sqTopGeo, whiteLineMat);
  sqTop.position.set(0, 3.53, sqZ);
  hoopGroup.add(sqTop);

  const sqBot = new THREE.Mesh(sqTopGeo, whiteLineMat);
  sqBot.position.set(0, 3.09, sqZ);
  hoopGroup.add(sqBot);

  const sqSideGeo = trackGeo(new THREE.BoxGeometry(sqThick, 0.45, 0.01));
  const sqLeft = new THREE.Mesh(sqSideGeo, whiteLineMat);
  sqLeft.position.set(-0.29, 3.31, sqZ);
  hoopGroup.add(sqLeft);

  const sqRight = new THREE.Mesh(sqSideGeo, whiteLineMat);
  sqRight.position.set(0.29, 3.31, sqZ);
  hoopGroup.add(sqRight);

  // Breakaway rim bracket + regulation 0.457m diameter orange steel rim at y = 3.05m
  const bracketGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.12, 0.15));
  const bracket = new THREE.Mesh(bracketGeo, accentOrangeMat);
  bracket.position.set(0, 3.04, 1.61);
  hoopGroup.add(bracket);

  const rimGeo = trackGeo(new THREE.TorusGeometry(0.228, 0.013, 12, 32));
  const rimMesh = new THREE.Mesh(rimGeo, accentOrangeMat);
  rimMesh.rotation.x = Math.PI / 2;
  rimMesh.position.set(0, 3.05, 1.33);
  rimMesh.castShadow = true;
  hoopGroup.add(rimMesh);

  // Procedural tapered woven net cylinder with wireframe lattice look
  const netGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.135, 0.43, 14, 5, true));
  const netMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe4e4e7,
      roughness: 0.9,
      metalness: 0.0,
      wireframe: true,
      transparent: true,
      opacity: 0.72,
    }),
  );
  const netMesh = new THREE.Mesh(netGeo, netMat);
  netMesh.position.set(0, 2.83, 1.33);
  hoopGroup.add(netMesh);

  group.add(hoopGroup);

  // 4. Pebbled NBA Basketball (regulation radius = 0.121m)
  const ballGeo = trackGeo(new THREE.SphereGeometry(0.121, 32, 24));
  const ballMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.ballAlbedo,
      bumpMap: textures.ballBump,
      bumpScale: 0.008,
      roughness: 0.62,
      metalness: 0.04,
    }),
  );
  const ballMesh = new THREE.Mesh(ballGeo, ballMat);
  ballMesh.castShadow = true;
  ballMesh.receiveShadow = true;
  group.add(ballMesh);

  // 5. Soft Radial Contact Shadows (grounded at y = 0.004 to prevent Z-fighting)
  const playerShadowGeo = trackGeo(new THREE.PlaneGeometry(1.35, 1.35));
  const playerShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const playerShadow = new THREE.Mesh(playerShadowGeo, playerShadowMat);
  playerShadow.rotation.x = -Math.PI / 2;
  playerShadow.position.set(0, 0.005, 0);
  group.add(playerShadow);

  const ballShadowGeo = trackGeo(new THREE.PlaneGeometry(0.46, 0.46));
  const ballShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.45,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const ballShadow = new THREE.Mesh(ballShadowGeo, ballShadowMat);
  ballShadow.rotation.x = -Math.PI / 2;
  ballShadow.position.set(0, 0.006, 0);
  group.add(ballShadow);

  // 6. Translucent Trailing Defender Ghost (visible during Contested Driving Layups)
  const ghostGroup = new THREE.Group();
  ghostGroup.name = 'TrailingDefenderGhost';
  const ghostMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.25,
      roughness: 0.4,
      metalness: 0.1,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
  );
  const ghostWireMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      wireframe: true,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    }),
  );

  const addGhostPart = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    pos: [number, number, number],
    rot: [number, number, number] = [0, 0, 0],
  ) => {
    const solid = new THREE.Mesh(geo, ghostMat);
    solid.position.set(...pos);
    solid.rotation.set(...rot);
    parent.add(solid);
    const wire = new THREE.Mesh(geo, ghostWireMat);
    wire.position.set(...pos);
    wire.rotation.set(...rot);
    parent.add(wire);
    return solid;
  };

  // Ghost torso & head
  const ghostTorso = new THREE.Group();
  ghostGroup.add(ghostTorso);
  addGhostPart(ghostTorso, trackGeo(new THREE.CylinderGeometry(0.185, 0.155, 0.56, 12)), [0, 1.32, 0]);
  addGhostPart(ghostTorso, trackGeo(new THREE.SphereGeometry(0.105, 12, 10)), [0, 1.76, 0.03]);

  // Ghost contesting arms (pivoted at shoulders so they lunge upward to contest!)
  const ghostRightArm = new THREE.Group();
  ghostRightArm.position.set(-0.22, 1.54, 0);
  ghostTorso.add(ghostRightArm);
  addGhostPart(ghostRightArm, trackGeo(new THREE.CapsuleGeometry(0.048, 0.54, 6, 10)), [0, -0.28, 0]);

  const ghostLeftArm = new THREE.Group();
  ghostLeftArm.position.set(0.22, 1.54, 0);
  ghostTorso.add(ghostLeftArm);
  addGhostPart(ghostLeftArm, trackGeo(new THREE.CapsuleGeometry(0.048, 0.54, 6, 10)), [0, -0.28, 0]);

  // Ghost legs (pivoted at hips for stride / jump)
  const ghostLeftLeg = new THREE.Group();
  ghostLeftLeg.position.set(0.11, 1.02, 0);
  ghostGroup.add(ghostLeftLeg);
  addGhostPart(ghostLeftLeg, trackGeo(new THREE.CapsuleGeometry(0.064, 0.86, 6, 10)), [0, -0.46, 0]);

  const ghostRightLeg = new THREE.Group();
  ghostRightLeg.position.set(-0.11, 1.02, 0);
  ghostGroup.add(ghostRightLeg);
  addGhostPart(ghostRightLeg, trackGeo(new THREE.CapsuleGeometry(0.064, 0.86, 6, 10)), [0, -0.46, 0]);

  ghostGroup.visible = false;
  group.add(ghostGroup);

  // 6b. Second Translucent Help-Side Paint Rim-Protector Ghost (visible during Heavy-Traffic Dunks)
  const paintGhostGroup = new THREE.Group();
  paintGhostGroup.name = 'PaintRimProtectorGhost';
  const paintGhostMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0xe11d48,
      emissiveIntensity: 0.24,
      roughness: 0.4,
      metalness: 0.1,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    }),
  );
  const paintGhostWireMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfda4af,
      wireframe: true,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    }),
  );

  const addPaintGhostPart = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    pos: [number, number, number],
  ) => {
    const solid = new THREE.Mesh(geo, paintGhostMat);
    solid.position.set(...pos);
    parent.add(solid);
    const wire = new THREE.Mesh(geo, paintGhostWireMat);
    wire.position.set(...pos);
    parent.add(wire);
    return solid;
  };

  const paintGhostTorso = new THREE.Group();
  paintGhostGroup.add(paintGhostTorso);
  addPaintGhostPart(
    paintGhostTorso,
    trackGeo(new THREE.CylinderGeometry(0.20, 0.17, 0.60, 12)),
    [0, 1.38, 0],
  );
  addPaintGhostPart(
    paintGhostTorso,
    trackGeo(new THREE.SphereGeometry(0.11, 12, 10)),
    [0, 1.84, 0.02],
  );

  const paintRightArm = new THREE.Group();
  paintRightArm.position.set(-0.24, 1.62, 0);
  paintGhostTorso.add(paintRightArm);
  addPaintGhostPart(
    paintRightArm,
    trackGeo(new THREE.CapsuleGeometry(0.052, 0.58, 6, 10)),
    [0, -0.30, 0],
  );

  const paintLeftArm = new THREE.Group();
  paintLeftArm.position.set(0.24, 1.62, 0);
  paintGhostTorso.add(paintLeftArm);
  addPaintGhostPart(
    paintLeftArm,
    trackGeo(new THREE.CapsuleGeometry(0.052, 0.58, 6, 10)),
    [0, -0.30, 0],
  );

  const paintLeftLeg = new THREE.Group();
  paintLeftLeg.position.set(0.12, 1.06, 0);
  paintGhostGroup.add(paintLeftLeg);
  addPaintGhostPart(
    paintLeftLeg,
    trackGeo(new THREE.CapsuleGeometry(0.068, 0.90, 6, 10)),
    [0, -0.48, 0],
  );

  const paintRightLeg = new THREE.Group();
  paintRightLeg.position.set(-0.12, 1.06, 0);
  paintGhostGroup.add(paintRightLeg);
  addPaintGhostPart(
    paintRightLeg,
    trackGeo(new THREE.CapsuleGeometry(0.068, 0.90, 6, 10)),
    [0, -0.48, 0],
  );

  paintGhostGroup.visible = false;
  group.add(paintGhostGroup);

  const updateTrailingGhost = (
    mode: GhostContextMode,
    driverRootPos: THREE.Vector3,
    t: number,
    peakTime: number,
    mirror: boolean,
    clipId: string,
  ) => {
    const visible = mode !== 'off';
    const isDunk = mode === 'dunk';
    ghostGroup.visible = visible;
    paintGhostGroup.visible = isDunk;

    // Reset breakaway rim & net to regulation rest whenever not actively slamming
    let rimFlexed = false;

    if (!visible) {
      rimMesh.rotation.x = Math.PI / 2;
      rimMesh.position.set(0, 3.05, 1.33);
      netMesh.position.set(0, 2.83, 1.33);
      netMesh.scale.set(1, 1, 1);
      netMesh.rotation.x = 0;
      return;
    }

    const sideSign = mirror ? -1 : 1;

    // Contesting Perimeter / Post Defender for Modern NBA Jump Shots & Signature Shooting Forms (+ Net Swish!)
    if (mode === 'jumpshot') {
      // Crisp nylon net swish synced to exact rim arrival time per shooting form
      const swishStart =
        clipId === 'form_steph_curry' ||
        clipId === 'form_tyrese_haliburton' ||
        clipId === 'form_lamelo_ball'
          ? 0.85
          : clipId === 'form_shawn_marion'
          ? 0.86
          : clipId === 'form_nikola_jokic'
          ? 0.89
          : 0.87;
      const swishPhase = (t - swishStart) / 0.11;
      rimMesh.rotation.x = Math.PI / 2;
      rimMesh.position.set(0, 3.05, 1.33);
      if (swishPhase > 0 && swishPhase < 1) {
        const swishWave = Math.sin(swishPhase * Math.PI);
        netMesh.position.set(0, 2.83 - swishWave * 0.03, 1.33);
        netMesh.scale.set(1 + swishWave * 0.14, 1 - swishWave * 0.06, 1 + swishWave * 0.14);
        netMesh.rotation.x = swishWave * 0.12;
      } else {
        netMesh.position.set(0, 2.83, 1.33);
        netMesh.scale.set(1, 1, 1);
        netMesh.rotation.x = 0;
      }

      const isQuickForm =
        clipId === 'form_steph_curry' ||
        clipId === 'form_shawn_marion' ||
        clipId === 'form_tyrese_haliburton' ||
        clipId === 'form_lamelo_ball';
      const contestLead = isQuickForm ? 0.06 : 0.14;
      const contestT = (t - (peakTime - contestLead)) / 0.44;
      const contestArc =
        contestT > 0 && contestT < 1 ? Math.sin(contestT * Math.PI) : 0;

      let defX = 0.06 * sideSign;
      let defY = contestArc * 0.42;
      let defZ = driverRootPos.z + 1.02;
      let leanX = 0.18 - contestArc * 0.24;

      if (clipId === 'jumpshot_stepback_3pt') {
        // Defender drops back on downhill jab, then sprints late closeout toward shooting hand!
        const retreat = Math.min(1, t / 0.34);
        const closeout = Math.max(0, Math.min(1, (t - 0.34) / 0.36));
        defZ = -0.35 + retreat * 0.45 - closeout * 1.05;
        defX = (-0.14 + closeout * 0.18) * sideSign;
        defY = contestArc * 0.38;
      } else if (clipId === 'jumpshot_turnaround_fadeaway' || clipId === 'jumpshot_oneleg_dirk_fade') {
        // Post defender stays tight on the hip and leaps straight up trying to contest the fadeaway
        defZ = driverRootPos.z + 0.88;
        defX = -0.1 * sideSign;
        defY = contestArc * 0.52;
      } else if (clipId.startsWith('form_')) {
        // Tailored perimeter closeout giving clean view of each superstar's signature release
        const closeout = Math.min(1, t / Math.max(0.12, peakTime + 0.04));
        const baseGap = isQuickForm ? 1.24 : 1.06;
        const leftyFlip = clipId === 'form_james_harden' ? -1 : 1;
        defZ = driverRootPos.z + baseGap + (1 - closeout) * 0.65;
        defX = (-0.24 + closeout * 0.22) * sideSign * leftyFlip;
        defY =
          clipId === 'form_kevin_durant'
            ? contestArc * 0.56 // Desperate max-jump still underneath KD's sky-high release!
            : clipId === 'form_nikola_jokic'
            ? contestArc * 0.36 // Heavy closeout trying to reach over Joker's trebuchet
            : contestArc * 0.46;
      } else {
        // Catch & Shoot / Pull-up high-speed closeout contest
        const closeout = Math.min(1, t / Math.max(0.1, peakTime));
        defZ = 0.25 - closeout * (0.25 - (driverRootPos.z + 0.92));
        defX = (-0.28 + closeout * 0.22) * sideSign;
        defY = contestArc * 0.48;
      }

      ghostGroup.position.set(defX, defY, defZ);
      ghostGroup.rotation.y = Math.PI;
      ghostTorso.rotation.x = leanX;
      ghostRightArm.rotation.x = -0.65 - contestArc * 2.1;
      ghostLeftArm.rotation.x = -0.55 - contestArc * 1.9;
      const stride = Math.sin(t * Math.PI * 4) * 0.26 * (1 - contestArc * 0.8);
      ghostLeftLeg.rotation.x = -0.18 + stride;
      ghostRightLeg.rotation.x = -0.18 - stride;
      return;
    }

    // Reactive On-Ball Perimeter Defender who bites on fakes and gets ankle-broken!
    if (mode === 'dribble') {
      rimMesh.rotation.x = Math.PI / 2;
      rimMesh.position.set(0, 3.05, 1.33);
      netMesh.position.set(0, 2.83, 1.33);
      netMesh.scale.set(1, 1, 1);
      netMesh.rotation.x = 0;

      let defX = 0;
      let defY = -0.1;
      let defZ = driverRootPos.z + 1.12;
      let defYaw = Math.PI;
      let leanX = 0.24;
      let rightReach = -0.65;
      let leftReach = -0.65;

      if (clipId === 'dribble_hesi_crossover') {
        // Defender bites upward on the tall rim-gaze hesi (t=0.34), gets crossed right, stumbles late!
        const hesiBite = Math.exp(-Math.pow((t - 0.36) / 0.14, 2));
        const shiftRight = Math.min(1, t / 0.56);
        const lateRecover = Math.max(0, (t - 0.62) / 0.38);
        defX = (-0.42 * shiftRight + lateRecover * 0.28) * sideSign;
        defY = -0.14 + hesiBite * 0.22;
        defZ = 0.42 + lateRecover * 0.28;
        defYaw = Math.PI + (shiftRight * 0.25 - lateRecover * 0.48) * sideSign;
        leanX = 0.26 - hesiBite * 0.28;
        rightReach = -0.55 - hesiBite * 1.45;
        leftReach = -0.6 - hesiBite * 0.9;
      } else if (clipId === 'dribble_tween_btb_combo') {
        // Defender lunges hard left (+X) on the tween drive sell (t=0.45), then gets crossed back right!
        const lungeLeft = Math.sin(Math.min(1, t / 0.62) * Math.PI * 0.92);
        const stumble = Math.max(0, (t - 0.58) / 0.42);
        defX = (0.58 * lungeLeft + stumble * 0.18) * sideSign;
        defZ = 0.52 + stumble * 0.18;
        defYaw = Math.PI - lungeLeft * 0.38 * sideSign;
        leanX = 0.28 + stumble * 0.16;
        leftReach = -0.85 - lungeLeft * 0.65;
        rightReach = -0.5;
      } else if (clipId === 'dribble_shammgod_whip') {
        // Defender reaches aggressively for the exposed right-hand push-out bait (t=0.38), whiffs air!
        const reachBait = Math.exp(-Math.pow((t - 0.38) / 0.16, 2));
        const whiffPast = Math.max(0, (t - 0.46) / 0.54);
        defX = (-0.54 * Math.min(1, t / 0.44) - whiffPast * 0.24) * sideSign;
        defZ = 0.55 - reachBait * 0.28 - whiffPast * 0.22;
        defYaw = Math.PI + (reachBait * 0.42 + whiffPast * 0.55) * sideSign;
        leanX = 0.24 + reachBait * 0.32;
        leftReach = -0.7 - reachBait * 1.35;
        rightReach = -0.45;
      } else if (clipId === 'dribble_stepback_snatch') {
        // Defender retreats fast on the downhill drive (t=0..0.48), stumbles backward into paint as shooter hops back!
        const retreat = Math.min(1, t / 0.54);
        const stumbleBack = Math.max(0, (t - 0.52) / 0.48);
        defX = (0.04 + stumbleBack * 0.08) * sideSign;
        defZ = 0.15 + retreat * 0.96 + stumbleBack * 0.32;
        defYaw = Math.PI - stumbleBack * 0.14 * sideSign;
        leanX = 0.26 - stumbleBack * 0.22;
        const lateContest = Math.max(0, (t - 0.72) / 0.28);
        rightReach = -0.6 - lateContest * 1.55;
        leftReach = -0.55 - lateContest * 1.1;
      } else {
        // In-and-Out 360° Spin: Defender bites left on In-Out (t=0.25), recovers right, gets sealed behind spin!
        const biteLeft = Math.exp(-Math.pow((t - 0.26) / 0.13, 2));
        const recoverRight = Math.max(0, Math.min(1, (t - 0.32) / 0.28));
        const sealedBehind = Math.max(0, (t - 0.58) / 0.42);
        defX = (biteLeft * 0.38 - recoverRight * 0.44 - sealedBehind * 0.15) * sideSign;
        defZ = 0.35 - sealedBehind * 0.42;
        defYaw = Math.PI + (recoverRight * 0.45 + sealedBehind * 0.85) * sideSign;
        leanX = 0.26;
        rightReach = -0.65 - recoverRight * 0.55;
        leftReach = -0.6 - biteLeft * 0.5;
      }

      ghostGroup.position.set(defX, defY, defZ);
      ghostGroup.rotation.y = defYaw;
      ghostTorso.rotation.x = leanX;
      ghostRightArm.rotation.x = rightReach;
      ghostLeftArm.rotation.x = leftReach;
      const slideStep = Math.sin(t * Math.PI * 4) * 0.28;
      ghostLeftLeg.rotation.x = -0.25 + slideStep;
      ghostRightLeg.rotation.x = -0.25 - slideStep;
      return;
    }

    // Close-range interior rim protector for all 10 Standing Dunks & Standing Layups
    if (clipId.startsWith('standing_')) {
      paintGhostGroup.visible = false;

      const isReverse = clipId.includes('reverse');
      const isQuickPop = clipId === 'standing_dunk_2h_quick';
      const isHeavyPoster =
        clipId === 'standing_dunk_2h_power' || clipId === 'standing_dunk_1h_athletic';
      const isUnderhand = clipId === 'standing_layup_1h_underhand';
      const isHighExt = clipId === 'standing_layup_1h_highext';

      // Tailored contest jump timing:
      // - Fast-Twitch quick dunk beats the help jump (defender leaps late!)
      // - Underhand scoop lures defender to jump early overhead so guard scoops underneath
      const contestLead = isQuickPop ? 0.04 : isUnderhand ? 0.2 : 0.14;
      const contestT = (t - (peakTime - contestLead)) / 0.42;
      const contestArc =
        contestT > 0 && contestT < 1 ? Math.sin(contestT * Math.PI) : 0;

      // Poster contact recoil backward on heavy standing power/athletic slams
      const recoilZ =
        isHeavyPoster && t > peakTime - 0.02
          ? Math.sin(Math.min(1, (t - (peakTime - 0.02)) / 0.34) * Math.PI) * 0.24
          : 0;

      let defX = 0.6 * sideSign;
      let defZ = 1.06 + recoilZ;
      let defYaw = Math.PI + 0.32 * sideSign;
      let jumpHeight = isDunk ? 0.56 : 0.48;

      if (isReverse) {
        // Defender commits to starting side of hoop and gets sealed behind the iron!
        defX = (clipId === 'standing_layup_1h_reverse' ? 0.66 : 0.62) * sideSign;
        defZ = 0.72;
        defYaw = Math.PI - 0.42 * sideSign;
        jumpHeight = 0.52;
      } else if (isHeavyPoster) {
        // Help rim-protector steps directly into restricted arc to meet the slam & absorbs recoil
        const stepIn = Math.min(1, t / Math.max(0.1, peakTime - 0.06));
        defX = THREE.MathUtils.lerp(0.84, 0.46, stepIn) * sideSign;
        defZ = 1.12 + recoilZ;
        defYaw = Math.PI + 0.24 * sideSign;
        jumpHeight = 0.62;
      } else if (isUnderhand) {
        // Big jumps high overhead while guard dips low and scoops under his arms
        defX = 0.48 * sideSign;
        defZ = 1.08;
        defYaw = Math.PI + 0.28 * sideSign;
        jumpHeight = 0.6;
      } else if (isHighExt) {
        // Tall blocker leaps straight up in front while finisher reaches over fingertips
        defX = -0.34 * sideSign;
        defZ = 1.14;
        defYaw = Math.PI - 0.18 * sideSign;
        jumpHeight = 0.54;
      } else if (isQuickPop) {
        // Late help contest arriving just after the fast-twitch punch
        defX = 0.56 * sideSign;
        defZ = 1.1;
        jumpHeight = 0.42;
      }

      ghostGroup.position.set(defX, contestArc * jumpHeight, defZ);
      ghostGroup.rotation.y = defYaw;
      ghostTorso.rotation.x = 0.14 * (1 - contestArc) - recoilZ * 1.1;
      ghostRightArm.rotation.x = -0.4 - contestArc * 2.45;
      ghostLeftArm.rotation.x = -0.4 - contestArc * 2.45;
      ghostLeftLeg.rotation.x = -0.14 + contestArc * 0.14;
      ghostRightLeg.rotation.x = -0.14 - contestArc * 0.14;

      if (isDunk) {
        const slamDt = t - (peakTime - 0.01);
        if (slamDt >= 0 && slamDt < 0.36) {
          rimFlexed = true;
          const powerScale = isHeavyPoster ? 1.25 : isQuickPop ? 0.85 : 1.0;
          const bendDir = isReverse ? -0.75 : 1.0;
          const downSnap = Math.max(0, 1 - slamDt / 0.13) * 0.18 * powerScale;
          const springVib =
            Math.exp(-slamDt * 10.5) * Math.sin(slamDt * Math.PI * 6.5) * 0.11 * powerScale;
          const totalBend = Math.max(-0.05, downSnap + springVib);
          rimMesh.rotation.x = Math.PI / 2 + totalBend * bendDir;
          rimMesh.position.set(0, 3.05 - totalBend * 0.18, 1.33 - totalBend * 0.03 * bendDir);
          const netWhip =
            Math.exp(-slamDt * 7.5) * Math.sin(slamDt * Math.PI * 6.5) * 0.24 * powerScale;
          netMesh.position.set(0, 2.83 - totalBend * 0.16, 1.33);
          netMesh.scale.set(
            1 + Math.abs(netWhip) * 0.58,
            1 - totalBend * 0.32,
            1 + Math.abs(netWhip) * 0.58,
          );
          netMesh.rotation.x = netWhip * 0.55 * bendDir;
        }
      } else {
        // Exact nylon net swish synced to when post-IK layup ball crosses y = 3.05 (peakTime + 0.22)
        const swishStart = Math.min(0.91, peakTime + 0.21);
        const swishPhase = (t - swishStart) / 0.13;
        if (swishPhase > 0 && swishPhase < 1) {
          rimFlexed = true;
          rimMesh.rotation.x = Math.PI / 2;
          rimMesh.position.set(0, 3.05, 1.33);
          const swishWave = Math.sin(swishPhase * Math.PI);
          netMesh.position.set(0, 2.83 - swishWave * 0.035, 1.33);
          netMesh.scale.set(1 + swishWave * 0.16, 1 - swishWave * 0.07, 1 + swishWave * 0.16);
          netMesh.rotation.x = swishWave * 0.14;
        }
      }

      if (!rimFlexed) {
        rimMesh.rotation.x = Math.PI / 2;
        rimMesh.position.set(0, 3.05, 1.33);
        netMesh.position.set(0, 2.83, 1.33);
        netMesh.scale.set(1, 1, 1);
        netMesh.rotation.x = 0;
      }
      return;
    }

    // Defender rides the driver's hip/back, trailing closely in traffic or getting frozen on Euro/Reverse cuts
    const hipSideOffset =
      clipId === 'layup_eurostep_cradle' || clipId === 'dunk_1h_euro_traffic'
        ? (-0.42 - t * 0.42) * sideSign // Gets frozen on the decoy plant side!
        : clipId === 'layup_reverse_underrim'
        ? (-0.48 - t * 0.25) * sideSign // Gets shielded behind the rim!
        : isDunk
        ? 0.42 * sideSign // Riding tight on the dunker's hip through traffic
        : 0.48 * sideSign;

    const trailZ = isDunk
      ? -0.34 - Math.max(0, t - peakTime) * 0.45
      : -0.68 - Math.max(0, t - peakTime) * 0.35;

    // Late chase-down / hip-ride contest jump peaking just after the driver's peak
    const contestT = (t - (peakTime - 0.14)) / 0.42;
    const jumpArc =
      contestT > 0 && contestT < 1 ? Math.sin(contestT * Math.PI) * (isDunk ? 0.74 : 0.68) : 0;

    ghostGroup.position.set(
      driverRootPos.x + hipSideOffset,
      jumpArc,
      driverRootPos.z + trailZ,
    );
    ghostGroup.rotation.y =
      clipId === 'layup_reverse_underrim' ? (mirror ? -0.6 : 0.6) : 0;

    // Forward sprint lean during chase, upright reach during late contest
    const reachAmt = contestT > 0 && contestT < 1 ? Math.sin(contestT * Math.PI) : 0;
    ghostTorso.rotation.x = 0.28 * (1 - reachAmt);
    ghostRightArm.rotation.x = -0.6 - reachAmt * 2.15;
    ghostLeftArm.rotation.x = -0.5 - reachAmt * 1.65;

    const stride = Math.sin(t * Math.PI * 5) * 0.42 * (1 - reachAmt * 0.7);
    ghostLeftLeg.rotation.x = stride;
    ghostRightLeg.rotation.x = -stride;

    // Heavy-traffic help-side paint rim-protector stepping across the restricted area to meet the dunker
    if (isDunk) {
      const slideIn = Math.min(1, t / Math.max(0.01, peakTime - 0.1));
      const basePaintX =
        clipId === 'dunk_1h_euro_traffic'
          ? -0.46 * sideSign
          : clipId === 'dunk_2h_power_poster' || clipId === 'dunk_2h_backscratcher_traffic'
          ? -0.18 * sideSign
          : -0.34 * sideSign;
      const startPaintX = basePaintX - 0.55 * sideSign;
      const paintX = THREE.MathUtils.lerp(startPaintX, basePaintX, slideIn);

      // Vertical rim-protection leap meeting the dunker at the apex, then slight poster contact pushback
      const paintContestT = (t - (peakTime - 0.18)) / 0.46;
      const paintJump =
        paintContestT > 0 && paintContestT < 1 ? Math.sin(paintContestT * Math.PI) * 0.66 : 0;
      const recoilZ =
        t > peakTime - 0.02
          ? Math.sin(Math.min(1, (t - (peakTime - 0.02)) / 0.34) * Math.PI) * 0.26
          : 0;

      paintGhostGroup.position.set(paintX, paintJump, 0.92 + recoilZ);
      paintGhostGroup.rotation.y = Math.PI + 0.16 * sideSign;

      const paintReach =
        paintContestT > 0 && paintContestT < 1 ? Math.sin(paintContestT * Math.PI) : 0;
      // Absorbs chest contact recoil backward on poster dunk impact
      paintGhostTorso.rotation.x = -recoilZ * 1.05;
      paintRightArm.rotation.x = -0.35 - paintReach * 2.55;
      paintLeftArm.rotation.x = -0.35 - paintReach * 2.55;
      paintLeftLeg.rotation.x = paintJump * 0.22;
      paintRightLeg.rotation.x = -paintJump * 0.18;

      // Breakaway Rim Flex & Net Ripple triggered on slam impact
      const slamDt = t - (peakTime - 0.015);
      if (slamDt >= 0 && slamDt < 0.36) {
        rimFlexed = true;
        const downSnap = Math.max(0, 1 - slamDt / 0.13) * 0.18;
        const springVib = Math.exp(-slamDt * 10.5) * Math.sin(slamDt * Math.PI * 6.5) * 0.11;
        const totalBend = Math.max(-0.04, downSnap + springVib);
        rimMesh.rotation.x = Math.PI / 2 + totalBend;
        rimMesh.position.set(0, 3.05 - totalBend * 0.18, 1.33 - totalBend * 0.03);

        const netWhip = Math.exp(-slamDt * 7.5) * Math.sin(slamDt * Math.PI * 6.5) * 0.22;
        netMesh.position.set(0, 2.83 - totalBend * 0.16, 1.33);
        netMesh.scale.set(
          1 + Math.abs(netWhip) * 0.55,
          1 - totalBend * 0.32,
          1 + Math.abs(netWhip) * 0.55,
        );
        netMesh.rotation.x = netWhip * 0.55;
      }
    }

    if (!rimFlexed) {
      rimMesh.rotation.x = Math.PI / 2;
      rimMesh.position.set(0, 3.05, 1.33);
      netMesh.position.set(0, 2.83, 1.33);
      netMesh.scale.set(1, 1, 1);
      netMesh.rotation.x = 0;
    }
  };

  // 7. Hardwood Legal Footwork Step-Plant Decals (Step 0 Gather, Step 1, Step 2 Takeoff)
  const stepDecalTextures: THREE.CanvasTexture[] = [];
  const createStepDecalTexture = (num: '0' | '1' | '2', ringHex: string) => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 128, 128);
      // Soft filled center disc
      ctx.beginPath();
      ctx.arc(64, 64, 48, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(10, 12, 16, 0.52)';
      ctx.fill();
      // Crisp outer ring
      ctx.beginPath();
      ctx.arc(64, 64, 52, 0, Math.PI * 2);
      ctx.strokeStyle = ringHex;
      ctx.lineWidth = 7;
      ctx.stroke();
      // Step numeral
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 54px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(num, 64, 67);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    stepDecalTextures.push(tex);
    return tex;
  };

  const stepSpecs: { num: '0' | '1' | '2'; color: string }[] = [
    { num: '0', color: '#38bdf8' },
    { num: '1', color: '#fbbf24' },
    { num: '2', color: '#f97316' },
  ];

  const stepDecalGeo = trackGeo(new THREE.PlaneGeometry(0.42, 0.42));
  const stepMeshes = stepSpecs.map((spec) => {
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        map: createStepDecalTexture(spec.num, spec.color),
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    const mesh = new THREE.Mesh(stepDecalGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(0, 0.009, 0);
    mesh.visible = false;
    mesh.renderOrder = 3;
    group.add(mesh);
    return { mesh, mat };
  });

  const updateFootworkMarkers = (
    visible: boolean,
    steps: FootworkStepMarkerInput[],
    currentTime: number,
  ) => {
    for (let i = 0; i < stepMeshes.length; i++) {
      const entry = stepMeshes[i];
      const step = steps.find((s) => s.stepNumber === i);
      if (!visible || !step) {
        entry.mesh.visible = false;
        continue;
      }
      entry.mesh.visible = true;
      entry.mesh.position.set(step.x, 0.009, step.z);
      const dt = currentTime - step.t;
      if (dt < -0.04) {
        // Upcoming legal step preview on floor
        entry.mat.opacity = 0.28;
        entry.mesh.scale.setScalar(0.86);
      } else if (dt >= -0.04 && dt <= 0.14) {
        // Crisp plant highlight pulse as sneaker hits hardwood
        const pulse = Math.sin(((dt + 0.04) / 0.18) * Math.PI);
        entry.mat.opacity = 0.95;
        entry.mesh.scale.setScalar(1.0 + pulse * 0.16);
      } else {
        // Completed legal step remains crisply visible so step count can be audited
        entry.mat.opacity = 0.68;
        entry.mesh.scale.setScalar(0.96);
      }
    }
  };

  // 8. Crisp Hardwood Bounce Impact Ring for Live Dribble Strikes
  const bounceRingGeo = trackGeo(new THREE.RingGeometry(0.14, 0.21, 32));
  const bounceRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf97316,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const bounceRing = new THREE.Mesh(bounceRingGeo, bounceRingMat);
  bounceRing.rotation.x = -Math.PI / 2;
  bounceRing.position.set(0, 0.011, 0);
  bounceRing.visible = false;
  bounceRing.renderOrder = 3;
  group.add(bounceRing);

  const updateDribbleRipple = (visible: boolean, ballPos: [number, number, number]) => {
    if (!visible || ballPos[1] > 0.28) {
      bounceRing.visible = false;
      return;
    }
    const proximity = Math.max(0, Math.min(1, (0.28 - ballPos[1]) / (0.28 - 0.121)));
    bounceRing.visible = true;
    bounceRing.position.set(ballPos[0], 0.011, ballPos[2]);
    const scale = 0.72 + (1 - proximity) * 1.05;
    bounceRing.scale.set(scale, scale, 1);
    bounceRingMat.opacity = proximity * 0.82;
  };

  return {
    group,
    hoopGroup,
    ballMesh,
    ballShadow,
    playerShadow,
    updateTrailingGhost,
    updateDribbleRipple,
    updateFootworkMarkers,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      stepDecalTextures.forEach((tex) => tex.dispose());
    },
  };
}
