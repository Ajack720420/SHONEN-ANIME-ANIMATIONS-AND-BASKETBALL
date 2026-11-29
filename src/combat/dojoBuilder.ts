import * as THREE from 'three';

export interface DojoBuildResult {
  group: THREE.Group;
  reachRingsGroup: THREE.Group;
  dummyRig: SparringDummyRig;
  dispose: () => void;
}

export interface SparringDummyRig {
  root: THREE.Group;
  pivot: THREE.Group;
  hitRing: THREE.Mesh;
  hitRingMat: THREE.MeshBasicMaterial;
  flashMaterials: THREE.MeshStandardMaterial[];
  recoilPitch: number;
  recoilPitchVel: number;
  recoilYaw: number;
  recoilYawVel: number;
  flashIntensity: number;
  ringProgress: number;
  triggerHit: (
    strikeWorldPos: [number, number, number],
    intensity?: number,
    isKatana?: boolean,
    fromBehind?: boolean,
    attackYawRad?: number,
  ) => void;
  triggerAirAction: (
    action: 'launchSky' | 'airJuggle' | 'spikeDown',
    targetY?: number,
  ) => void;
  getAirHeight: () => number;
  getAirVelocity: () => number;
  setDeterministicAirState: (
    airY: number,
    airVelY: number,
    isAirborne: boolean,
    shockwave?: 'launch' | 'slam',
  ) => void;
  update: (dt: number) => void;
  reset: () => void;
}

/**
 * Generates a high-resolution World Tournament Martial Arts Dojo limestone tile texture
 * with 1.0 m grid joints, stone micro-variation, and cardinal orientation bands.
 */
function createDojoTileTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Base warm World Tournament sandstone/limestone tone
  ctx.fillStyle = '#d9ccb2';
  ctx.fillRect(0, 0, size, size);

  // 4x4 tiles per repeat (so 12m arena with repeat 3 => exact 1.0m x 1.0m tiles!)
  const tilesPerSide = 4;
  const tilePx = size / tilesPerSide;

  // Deterministic pseudo-random stone shading per tile
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let ty = 0; ty < tilesPerSide; ty++) {
    for (let tx = 0; tx < tilesPerSide; tx++) {
      const shade = Math.round((rand() - 0.5) * 14);
      const r = Math.min(240, Math.max(185, 217 + shade));
      const g = Math.min(230, Math.max(175, 203 + shade));
      const b = Math.min(205, Math.max(150, 176 + shade));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(tx * tilePx + 3, ty * tilePx + 3, tilePx - 6, tilePx - 6);

      // Subtle bevel highlight top-left
      ctx.fillStyle = 'rgba(255,250,238,0.22)';
      ctx.fillRect(tx * tilePx + 3, ty * tilePx + 3, tilePx - 6, 4);
      ctx.fillRect(tx * tilePx + 3, ty * tilePx + 3, 4, tilePx - 6);

      // Subtle stone grain speckles
      for (let s = 0; s < 48; s++) {
        const sx = tx * tilePx + 8 + rand() * (tilePx - 16);
        const sy = ty * tilePx + 8 + rand() * (tilePx - 16);
        const alpha = 0.04 + rand() * 0.07;
        ctx.fillStyle = rand() > 0.5 ? `rgba(110,92,66,${alpha})` : `rgba(255,252,244,${alpha})`;
        ctx.fillRect(sx, sy, 2 + rand() * 4, 2 + rand() * 3);
      }
    }
  }

  // Crisp 1.0 m mortar seams
  ctx.strokeStyle = '#7e715d';
  ctx.lineWidth = 4;
  for (let i = 0; i <= tilesPerSide; i++) {
    const p = i * tilePx;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3); // 12 m / (4 * 3) = exact 1.00 m grid tiles!
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds the composite 8-part Martial Arts Sparring Dummy positioned at (0, 0, +1.18 m)
 * so its front golden strike pad sits cleanly at Z ≈ +0.98 m (calibrated strike sweet spot)
 * with spring-damper recoil physics and crimson/gold emissive impact flash.
 */
function buildSparringDummy(): SparringDummyRig {
  const root = new THREE.Group();
  root.name = 'SparringDummy';
  root.position.set(0, 0, 1.18);

  // 1. Weighted cast-iron & stone floor base (stays stationary while upper dummy recoils)
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x262934,
    roughness: 0.65,
    metalness: 0.45,
  });
  const baseDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.31, 0.11, 24), baseMat);
  baseDisc.position.y = 0.055;
  baseDisc.castShadow = true;
  baseDisc.receiveShadow = true;
  root.add(baseDisc);

  const baseTrim = new THREE.Mesh(
    new THREE.TorusGeometry(0.285, 0.016, 10, 28),
    new THREE.MeshStandardMaterial({ color: 0xd99b26, roughness: 0.35, metalness: 0.65 }),
  );
  baseTrim.rotation.x = Math.PI / 2;
  baseTrim.position.y = 0.11;
  root.add(baseTrim);

  // Recoil pivot mounted right above base shock mount
  const pivot = new THREE.Group();
  pivot.position.set(0, 0.11, 0);
  root.add(pivot);

  // 2. Heavy steel recoil spring post
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x3b404e,
    roughness: 0.4,
    metalness: 0.72,
  });
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.72, 16), steelMat);
  post.position.y = 0.36;
  post.castShadow = true;
  pivot.add(post);

  // Coiled shock collar rings
  for (let i = 0; i < 4; i++) {
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.012, 8, 18), steelMat);
    coil.rotation.x = Math.PI / 2;
    coil.position.y = 0.09 + i * 0.045;
    pivot.add(coil);
  }

  // Materials that flash crimson/gold on hit
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x3a2420,
    roughness: 0.72,
    metalness: 0.08,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
  });
  const padMat = new THREE.MeshStandardMaterial({
    color: 0xb92b27,
    roughness: 0.62,
    metalness: 0.12,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0x2b303f,
    roughness: 0.55,
    metalness: 0.25,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
  });
  const crestMat = new THREE.MeshStandardMaterial({
    color: 0xf4b63d,
    roughness: 0.35,
    metalness: 0.45,
    emissive: new THREE.Color(0x000000),
    emissiveIntensity: 0,
  });

  // 3. Lower abdomen padded drum (y = 0.72..1.02)
  const lowerTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.145, 0.32, 20), leatherMat);
  lowerTorso.position.y = 0.85;
  lowerTorso.castShadow = true;
  lowerTorso.receiveShadow = true;
  pivot.add(lowerTorso);

  // 4. Upper chest strike cylinder (y = 1.00..1.40)
  const upperTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.168, 0.40, 22), padMat);
  upperTorso.position.y = 1.19;
  upperTorso.castShadow = true;
  upperTorso.receiveShadow = true;
  pivot.add(upperTorso);

  // 5. Front chest target plate + gold target emblem facing fighter (-Z local)
  const targetPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.03, 20), crestMat);
  targetPlate.rotation.x = Math.PI / 2;
  targetPlate.position.set(0, 1.21, -0.195);
  pivot.add(targetPlate);

  const innerTarget = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.036, 18), padMat);
  innerTarget.rotation.x = Math.PI / 2;
  innerTarget.position.set(0, 1.21, -0.198);
  pivot.add(innerTarget);

  // 6. Shoulder cap & neck collar
  const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.205, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), leatherMat);
  shoulderCap.scale.set(1, 0.42, 1);
  shoulderCap.position.y = 1.39;
  pivot.add(shoulderCap);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.072, 0.11, 14), steelMat);
  neck.position.y = 1.47;
  pivot.add(neck);

  // 7. Armored head strike dome (y ~ 1.59, total dummy height ~ 1.72m matching 1.75m fighter!)
  const head = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.10, 10, 18), headMat);
  head.position.y = 1.60;
  head.castShadow = true;
  pivot.add(head);

  const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.109, 0.109, 0.036, 20, 1, false, Math.PI * 0.72, Math.PI * 0.56), crestMat);
  visor.position.y = 1.62;
  pivot.add(visor);

  // 8. Compact Wing-Chun wooden/padded sparring guard pegs on sides
  const pegGeo = new THREE.CylinderGeometry(0.028, 0.034, 0.24, 12);
  pegGeo.rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    const peg = new THREE.Mesh(pegGeo, leatherMat);
    peg.position.set(side * 0.18, 1.24, -0.14);
    peg.rotation.y = side * -0.22;
    peg.castShadow = true;
    pivot.add(peg);
  }

  // Impact shockwave ring that expands at the contact point on hit
  const hitRingMat = new THREE.MeshBasicMaterial({
    color: 0xffc13b,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const hitRing = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.11, 28), hitRingMat);
  hitRing.position.set(0, 1.2, -0.22);
  hitRing.visible = false;
  root.add(hitRing);

  // Radial anime impact spark burst (12 crisp tapered shards erupting from contact point!)
  const SPARK_COUNT = 12;
  const sparkGroup = new THREE.Group();
  sparkGroup.visible = false;
  root.add(sparkGroup);
  const sparkGeo = new THREE.ConeGeometry(0.012, 0.15, 5);
  sparkGeo.rotateX(Math.PI / 2);
  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0xffd166,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const sparkMeshes: THREE.Mesh[] = [];
  const sparkDirs: THREE.Vector3[] = [];
  for (let i = 0; i < SPARK_COUNT; i++) {
    const angle = (i / SPARK_COUNT) * Math.PI * 2 + (i % 2 === 0 ? 0.14 : -0.14);
    const zSpray = -0.35 - (i % 3) * 0.22;
    const dir = new THREE.Vector3(Math.cos(angle), Math.sin(angle), zSpray).normalize();
    sparkDirs.push(dir);
    const m = new THREE.Mesh(sparkGeo, sparkMat);
    m.lookAt(dir);
    sparkGroup.add(m);
    sparkMeshes.push(m);
  }
  let sparkProgress = 1;
  let sparkScale = 1;

  // Ground shockwave crater ring when dummy launches into the sky or gets meteor-spiked into the floor!
  const groundWaveMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const groundWave = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.34, 36), groundWaveMat);
  groundWave.rotation.x = -Math.PI / 2;
  groundWave.position.set(0, 0.02, 0);
  groundWave.visible = false;
  root.add(groundWave);
  let groundWaveProgress = 1;

  // Airborne launch / juggle / meteor-spike physics state
  let airY = 0;
  let airVelY = 0;
  let airTargetY = 2.35;
  let airState: 'grounded' | 'rising' | 'hover' | 'spiking' = 'grounded';
  let airHoverTimer = 0;
  let airSpinZ = 0;
  let airSpinZVel = 0;
  let deterministicAirDriven = false;
  let prevDeterministicAirY = 0;

  const triggerGroundWave = (colorHex: number) => {
    groundWaveProgress = 0;
    groundWaveMat.color.setHex(colorHex);
    groundWaveMat.opacity = 0.92;
    groundWave.scale.setScalar(0.6);
    groundWave.visible = true;
  };

  const flashMaterials = [leatherMat, padMat, headMat, crestMat];
  const flashColor = new THREE.Color(0xff4a1c);
  const katanaFlashColor = new THREE.Color(0x38bdf8);
  const zeroColor = new THREE.Color(0x000000);
  let activeFlashColor = flashColor;

  const rig: SparringDummyRig = {
    root,
    pivot,
    hitRing,
    hitRingMat,
    flashMaterials,
    recoilPitch: 0,
    recoilPitchVel: 0,
    recoilYaw: 0,
    recoilYawVel: 0,
    flashIntensity: 0,
    ringProgress: 1,
    triggerHit(strikeWorldPos, intensity = 1.0, isKatana = false, fromBehind = false, attackYawRad?: number) {
      // Push dummy away from attacker in full 360° horizontal plane (front, behind, left/right flanks!)
      const clampedInt = Math.max(0.5, Math.min(1.6, intensity));
      const yaw = attackYawRad !== undefined ? attackYawRad : fromBehind ? Math.PI : 0;
      const dirX = Math.sin(yaw);
      const dirZ = Math.cos(yaw);
      rig.recoilPitchVel = 3.4 * clampedInt * dirZ;
      if (Math.abs(dirZ) > 0.35) {
        rig.recoilPitch = dirZ < 0
          ? Math.min(rig.recoilPitch, -0.08 * clampedInt)
          : Math.max(rig.recoilPitch, 0.08 * clampedInt);
      }
      // Flank lateral lean impulse when struck from left (+X) or right (-X) flank
      if (Math.abs(dirX) > 0.35) {
        airSpinZVel -= 3.6 * clampedInt * dirX;
      }
      // Lateral twist based on strike X offset
      const lat = Math.max(-0.45, Math.min(0.45, strikeWorldPos[0]));
      rig.recoilYawVel = lat * 7.5 * clampedInt * (dirZ >= 0 ? 1 : -1);
      rig.flashIntensity = 1.0;
      rig.ringProgress = 0.0;
      sparkProgress = 0.0;
      sparkScale = clampedInt;
      activeFlashColor = isKatana && clampedInt < 1.25 ? katanaFlashColor : flashColor;

      // Position shockwave ring & spark burst on exact struck face of the dummy (front, behind, or flank!)
      const localY = Math.max(0.45, Math.min(1.72, strikeWorldPos[1])) + airY;
      const lateral = Math.max(-0.18, Math.min(0.18, strikeWorldPos[0]));
      const faceX = -dirX * 0.21 + dirZ * lateral;
      const faceZ = -dirZ * 0.21 - dirX * lateral;
      hitRing.position.set(faceX, localY, faceZ);
      hitRing.rotation.set(0, yaw, 0);
      hitRing.scale.setScalar(0.65);
      hitRing.visible = true;
      hitRingMat.color.setHex(
        isKatana ? (clampedInt >= 1.25 ? 0xff2a3c : 0x38bdf8) : clampedInt >= 1.25 ? 0xff451f : 0xffc13b,
      );
      hitRingMat.opacity = 0.95;

      sparkGroup.position.set(-dirX * 0.22 + dirZ * lateral, localY, -dirZ * 0.22 - dirX * lateral);
      sparkGroup.rotation.set(0, yaw, 0);
      sparkGroup.visible = true;
      sparkMat.color.setHex(
        isKatana ? (clampedInt >= 1.25 ? 0xff5a6e : 0x7dd3fc) : clampedInt >= 1.25 ? 0xff6b2b : 0xffe066,
      );
      sparkMat.opacity = 0.95;
      for (let i = 0; i < SPARK_COUNT; i++) {
        sparkMeshes[i].position.set(0, 0, 0);
        sparkMeshes[i].scale.set(1, 1, 0.7 * clampedInt);
      }
    },
    triggerAirAction(action, targetY = 2.35) {
      if (action === 'launchSky') {
        airTargetY = targetY;
        airState = 'rising';
        airVelY = 14.5;
        airHoverTimer = 2.6;
        airSpinZVel = 4.2;
        rig.recoilPitchVel = -5.2;
        triggerGroundWave(0x38bdf8);
      } else if (action === 'airJuggle') {
        airTargetY = targetY;
        if (airY < targetY - 0.35) {
          airY = targetY - 0.12;
        }
        airState = 'hover';
        airVelY = 2.6;
        airHoverTimer = 2.4;
        airSpinZVel = (Math.random() > 0.5 ? 1 : -1) * 3.8;
      } else if (action === 'spikeDown') {
        airState = 'spiking';
        airVelY = -21.0;
        airHoverTimer = 0;
        airSpinZVel = -6.5;
        rig.recoilPitchVel = 6.2;
      }
    },
    getAirHeight() {
      return airY;
    },
    getAirVelocity() {
      return airVelY;
    },
    setDeterministicAirState(nextAirY, nextAirVelY, isAirborne, shockwave) {
      deterministicAirDriven = true;
      const wasGrounded = prevDeterministicAirY <= 0.05;
      const nowGrounded = nextAirY <= 0.05;
      if (shockwave === 'launch' || (wasGrounded && nextAirY > 0.18 && nextAirVelY > 3)) {
        triggerGroundWave(0x38bdf8);
        airSpinZVel = 3.8;
      } else if (shockwave === 'slam' || (!wasGrounded && nowGrounded && prevDeterministicAirY > 0.35)) {
        triggerGroundWave(0xff451f);
        rig.recoilPitchVel = 4.6;
      }
      airY = Math.max(0, nextAirY);
      airVelY = nextAirVelY;
      airState = isAirborne ? (nextAirVelY > 1.5 ? 'rising' : nextAirVelY < -6 ? 'spiking' : 'hover') : 'grounded';
      prevDeterministicAirY = airY;
      pivot.position.y = 0.11 + airY;
    },
    update(dt: number) {
      const step = Math.min(dt, 0.05);

      // Airborne launch / hang-juggle / meteor-spike physics (skipped when driven deterministically by continuity plan)
      if (!deterministicAirDriven) {
        if (airState === 'rising') {
          airY += airVelY * step;
          const distLeft = airTargetY - airY;
          if (distLeft <= 0.08 || airVelY <= 0.4) {
            airY = airTargetY;
            airVelY = 0;
            airState = 'hover';
          } else {
            // Exponential ease into dramatic anime mid-air suspension apex
            airVelY = Math.max(1.8, distLeft * 11.5);
          }
        } else if (airState === 'hover') {
          airHoverTimer -= step;
          // Gentle anime air-juggle bounce around targetY
          const springAcc = (airTargetY - airY) * 28 - airVelY * 6.5;
          airVelY += springAcc * step;
          airY = Math.max(0.2, airY + airVelY * step);
          if (airHoverTimer <= 0) {
            airState = 'spiking';
            airVelY = -6.0;
          }
        } else if (airState === 'spiking') {
          airVelY -= 38 * step;
          airY += airVelY * step;
          if (airY <= 0) {
            airY = 0;
            airVelY = 0;
            airState = 'grounded';
            airSpinZ = 0;
            airSpinZVel = 0;
            rig.recoilPitchVel = 5.4;
            triggerGroundWave(0xff451f);
          }
        }
      }

      if (airState !== 'grounded') {
        const spinAcc = -18 * airSpinZ - 5.5 * airSpinZVel;
        airSpinZVel += spinAcc * step;
        airSpinZ += airSpinZVel * step;
      } else {
        airSpinZ *= Math.max(0, 1 - step * 12);
      }

      pivot.position.y = 0.11 + airY;

      // Stiff damped spring for snappy anime knockback recoil
      const k = 95;
      const d = 13;
      const accP = -k * rig.recoilPitch - d * rig.recoilPitchVel;
      rig.recoilPitchVel += accP * step;
      rig.recoilPitch += rig.recoilPitchVel * step;
      rig.recoilPitch = Math.max(-0.46, Math.min(0.46, rig.recoilPitch));

      const accY = -85 * rig.recoilYaw - 12 * rig.recoilYawVel;
      rig.recoilYawVel += accY * step;
      rig.recoilYaw += rig.recoilYawVel * step;

      pivot.rotation.x = rig.recoilPitch;
      pivot.rotation.y = rig.recoilYaw;
      pivot.rotation.z = airSpinZ;

      if (groundWaveProgress < 1) {
        groundWaveProgress = Math.min(1, groundWaveProgress + step * 2.8);
        const s = 0.6 + groundWaveProgress * 4.4;
        groundWave.scale.setScalar(s);
        groundWaveMat.opacity = (1 - groundWaveProgress) * 0.85;
        if (groundWaveProgress >= 1) {
          groundWave.visible = false;
        }
      }

      if (rig.flashIntensity > 0.002) {
        rig.flashIntensity = Math.max(0, rig.flashIntensity - step * 4.5);
        for (const m of flashMaterials) {
          m.emissive.copy(activeFlashColor);
          m.emissiveIntensity = rig.flashIntensity * 1.15;
        }
      } else if (rig.flashIntensity !== 0) {
        rig.flashIntensity = 0;
        for (const m of flashMaterials) {
          m.emissive.copy(zeroColor);
          m.emissiveIntensity = 0;
        }
      }

      if (rig.ringProgress < 1) {
        rig.ringProgress = Math.min(1, rig.ringProgress + step * 4.2);
        const s = 0.65 + rig.ringProgress * 3.1;
        hitRing.scale.setScalar(s);
        hitRingMat.opacity = (1 - rig.ringProgress) * 0.9;
        if (rig.ringProgress >= 1) {
          hitRing.visible = false;
        }
      }

      if (sparkProgress < 1) {
        sparkProgress = Math.min(1, sparkProgress + step * 4.8);
        const easeOut = 1 - (1 - sparkProgress) * (1 - sparkProgress);
        const dist = easeOut * 0.44 * sparkScale;
        const fade = Math.max(0, 1 - sparkProgress);
        sparkMat.opacity = fade * 0.95;
        for (let i = 0; i < SPARK_COUNT; i++) {
          const dir = sparkDirs[i];
          const variance = 0.8 + (i % 3) * 0.16;
          sparkMeshes[i].position.set(
            dir.x * dist * variance,
            dir.y * dist * variance,
            dir.z * dist * variance,
          );
          sparkMeshes[i].scale.set(fade * 1.1, fade * 1.1, (0.45 + fade * 0.95) * sparkScale);
        }
        if (sparkProgress >= 1) {
          sparkGroup.visible = false;
        }
      }
    },
    reset() {
      rig.recoilPitch = 0;
      rig.recoilPitchVel = 0;
      rig.recoilYaw = 0;
      rig.recoilYawVel = 0;
      rig.flashIntensity = 0;
      rig.ringProgress = 1;
      sparkProgress = 1;
      groundWaveProgress = 1;
      airY = 0;
      airVelY = 0;
      airState = 'grounded';
      airHoverTimer = 0;
      airSpinZ = 0;
      airSpinZVel = 0;
      deterministicAirDriven = false;
      prevDeterministicAirY = 0;
      pivot.position.set(0, 0.11, 0);
      pivot.rotation.set(0, 0, 0);
      hitRing.visible = false;
      sparkGroup.visible = false;
      groundWave.visible = false;
      for (const m of flashMaterials) {
        m.emissive.copy(zeroColor);
        m.emissiveIntensity = 0;
      }
    },
  };

  return rig;
}

/**
 * Builds the complete World Tournament Martial Arts Dojo environment:
 *  - 12m x 12m limestone tile arena with exact 1.0m tile grid
 *  - Raised stone platform border + 4 World Tournament corner pillars with amber lanterns
 *  - Calibrated 0.90m (Gold sweet-spot) & 1.00m (Crimson outer) distance reach rings + +Z centerline
 *  - Composite 8-part Sparring Dummy at (0, 0, +0.95 m)
 */
export function buildShonenDojo(maxAnisotropy: number): DojoBuildResult {
  const group = new THREE.Group();
  group.name = 'ShonenDojo';

  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Main 12m x 12m raised limestone tile floor (top surface flush at y = 0.00m!)
  const tileTex = createDojoTileTexture(maxAnisotropy);
  disposables.push(tileTex);

  const deckGeo = new THREE.BoxGeometry(12, 0.42, 12);
  const deckMat = new THREE.MeshStandardMaterial({
    map: tileTex,
    roughness: 0.84,
    metalness: 0.04,
  });
  const sideMat = new THREE.MeshStandardMaterial({
    color: 0xa4967c,
    roughness: 0.9,
    metalness: 0.02,
  });
  disposables.push(deckGeo, deckMat, sideMat);

  const deck = new THREE.Mesh(deckGeo, [sideMat, sideMat, deckMat, sideMat, sideMat, sideMat]);
  deck.position.y = -0.21;
  deck.receiveShadow = true;
  group.add(deck);

  // Subtle surrounding lower stadium floor so camera orbits never see an empty void
  const outerFloorGeo = new THREE.CircleGeometry(38, 48);
  const outerFloorMat = new THREE.MeshStandardMaterial({
    color: 0x1a1e2b,
    roughness: 0.95,
    metalness: 0.05,
  });
  disposables.push(outerFloorGeo, outerFloorMat);
  const outerFloor = new THREE.Mesh(outerFloorGeo, outerFloorMat);
  outerFloor.rotation.x = -Math.PI / 2;
  outerFloor.position.y = -0.43;
  outerFloor.receiveShadow = true;
  group.add(outerFloor);

  // 2. Crimson & gold perimeter ring-out trim around the 12m tournament square
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xb53425,
    roughness: 0.65,
    metalness: 0.12,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xdca032,
    roughness: 0.42,
    metalness: 0.55,
  });
  disposables.push(trimMat, goldTrimMat);

  const borderLen = 12.18;
  const edgeGeo = new THREE.BoxGeometry(borderLen, 0.04, 0.16);
  disposables.push(edgeGeo);
  for (const [x, z, rotY] of [
    [0, 6.01, 0],
    [0, -6.01, 0],
    [6.01, 0, Math.PI / 2],
    [-6.01, 0, Math.PI / 2],
  ] as Array<[number, number, number]>) {
    const bar = new THREE.Mesh(edgeGeo, trimMat);
    bar.position.set(x, -0.015, z);
    bar.rotation.y = rotY;
    bar.receiveShadow = true;
    group.add(bar);
  }

  // 3. Four World Tournament corner pillars with warm glowing lanterns
  const pillarStoneMat = new THREE.MeshStandardMaterial({
    color: 0xc2b59a,
    roughness: 0.85,
    metalness: 0.04,
  });
  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0xffd27a,
    emissive: new THREE.Color(0xff9a2e),
    emissiveIntensity: 1.35,
    roughness: 0.3,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x263148,
    roughness: 0.58,
    metalness: 0.25,
  });
  disposables.push(pillarStoneMat, lanternMat, roofMat);

  const baseBoxGeo = new THREE.BoxGeometry(0.76, 0.42, 0.76);
  const shaftGeo = new THREE.BoxGeometry(0.46, 2.35, 0.46);
  const lanternGeo = new THREE.BoxGeometry(0.36, 0.42, 0.36);
  const capGeo = new THREE.ConeGeometry(0.56, 0.36, 4);
  capGeo.rotateY(Math.PI / 4);
  disposables.push(baseBoxGeo, shaftGeo, lanternGeo, capGeo);

  for (const sx of [-5.85, 5.85]) {
    for (const sz of [-5.85, 5.85]) {
      const pGroup = new THREE.Group();
      pGroup.position.set(sx, 0, sz);

      const pBase = new THREE.Mesh(baseBoxGeo, pillarStoneMat);
      pBase.position.y = 0.21;
      pBase.castShadow = true;
      pBase.receiveShadow = true;
      pGroup.add(pBase);

      const pShaft = new THREE.Mesh(shaftGeo, pillarStoneMat);
      pShaft.position.y = 1.59;
      pShaft.castShadow = true;
      pGroup.add(pShaft);

      const pBand = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.1, 0.52), trimMat);
      pBand.position.y = 2.68;
      pGroup.add(pBand);

      const pLantern = new THREE.Mesh(lanternGeo, lanternMat);
      pLantern.position.y = 2.94;
      pGroup.add(pLantern);

      const pCap = new THREE.Mesh(capGeo, roofMat);
      pCap.position.y = 3.32;
      pCap.castShadow = true;
      pGroup.add(pCap);

      group.add(pGroup);
    }
  }

  // 4. Calibrated Reach Calibration Overlay (0.50m stance, 0.90m Gold target, 1.00m Crimson max + +Z axis)
  const reachRingsGroup = new THREE.Group();
  reachRingsGroup.name = 'ReachCalibrationRings';
  group.add(reachRingsGroup);

  const makeRing = (radius: number, thickness: number, color: number, opacity: number) => {
    const geo = new THREE.RingGeometry(radius - thickness / 2, radius + thickness / 2, 72);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    disposables.push(geo, mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.004;
    return mesh;
  };

  // Origin center stance cross
  reachRingsGroup.add(makeRing(0.45, 0.014, 0x3b82f6, 0.42));
  // 0.90 m calibrated sweet-spot strike ring (Gold)
  reachRingsGroup.add(makeRing(0.9, 0.026, 0xf59e0b, 0.88));
  // 1.00 m upper reach boundary ring (Crimson)
  reachRingsGroup.add(makeRing(1.0, 0.022, 0xef4444, 0.78));
  // Subtle 2.00 m outer sparring circle
  reachRingsGroup.add(makeRing(2.0, 0.018, 0x64748b, 0.35));

  // Forward (+Z) strike axis bar from origin to dummy (+1.18m)
  const axisGeo = new THREE.PlaneGeometry(0.026, 1.18);
  const axisMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  disposables.push(axisGeo, axisMat);
  const axisLine = new THREE.Mesh(axisGeo, axisMat);
  axisLine.rotation.x = -Math.PI / 2;
  axisLine.position.set(0, 0.005, 0.59);
  reachRingsGroup.add(axisLine);

  // Subtle tick at exact 0.98m front strike-pad plane
  const tickGeo = new THREE.PlaneGeometry(0.46, 0.018);
  const tickMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    transparent: true,
    opacity: 0.8,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  disposables.push(tickGeo, tickMat);
  const tickLine = new THREE.Mesh(tickGeo, tickMat);
  tickLine.rotation.x = -Math.PI / 2;
  tickLine.position.set(0, 0.006, 0.98);
  reachRingsGroup.add(tickLine);

  // 5. Composite 8-Part Sparring Dummy at (0, 0, +1.18m)
  const dummyRig = buildSparringDummy();
  group.add(dummyRig.root);

  return {
    group,
    reachRingsGroup,
    dummyRig,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
