import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ANIMATION_CLIPS, computeFootWorldXZ, evaluateClipPose } from '../animation/clips';
import { exportClipsToGLB, exportRigToGLB } from '../animation/exporters';
import {
  AnimationClipSpec,
  CameraPresetId,
  TuningOptions,
  ViewportOptions,
} from '../animation/rigSpec';
import { buildCourtEnvironment, FootworkStepMarkerInput } from './courtBuilder';
import { buildDefenderRig, DefenderRigInstance } from './defenderRig';
import { createProceduralTextures } from './textures';

export interface Viewport3DHandle {
  exportCurrentGLB: () => Promise<ArrayBuffer>;
  exportAllClipsGLB: (clips?: AnimationClipSpec[]) => Promise<ArrayBuffer>;
  exportUnityDunksGLB: () => Promise<ArrayBuffer>;
  exportUnityAllGLB: (clips?: AnimationClipSpec[]) => Promise<ArrayBuffer>;
  jumpToCamera: (preset: CameraPresetId) => void;
}

interface Viewport3DProps {
  clip: AnimationClipSpec;
  tuning: TuningOptions;
  viewOpts: ViewportOptions;
  isPlaying: boolean;
  speed: number;
  loop: boolean;
  scrubTime: number;
  scrubNonce: number;
  cameraPreset: CameraPresetId;
  cameraNonce: number;
  onTimeUpdate: (
    normalizedTime: number,
    inContact: boolean,
    phaseLabel: string,
    footworkLabel: string | null,
  ) => void;
}

const CAMERA_PRESETS: Record<
  CameraPresetId,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  broadcast: { pos: [3.45, 2.15, 2.75], target: [0.0, 1.32, 0.25] },
  rimSide: { pos: [3.85, 1.85, 0.2], target: [0.0, 1.45, 0.2] },
  baseline: { pos: [-2.35, 0.88, 2.95], target: [0.0, 1.55, 0.15] },
  topDown: { pos: [0.05, 6.2, -1.9], target: [0.0, 0.6, 0.2] },
  front: { pos: [0.15, 1.55, 3.85], target: [0.0, 1.25, 0.1] },
};

// Module-scope reusable vectors (zero GC in render loop)
const _rootWorld = new THREE.Vector3();
const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const Viewport3D = forwardRef<Viewport3DHandle, Viewport3DProps>(function Viewport3D(
  {
    clip,
    tuning,
    viewOpts,
    isPlaying,
    speed,
    loop,
    scrubTime,
    scrubNonce,
    cameraPreset,
    cameraNonce,
    onTimeUpdate,
  },
  ref,
) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextError, setContextError] = useState<string | null>(null);

  // Store live props in refs so WebGL mount lifecycle stays 100% stable
  const stateRef = useRef({
    clip,
    tuning,
    viewOpts,
    isPlaying,
    speed,
    loop,
    normalizedTime: scrubTime,
    onTimeUpdate,
  });

  stateRef.current.clip = clip;
  stateRef.current.tuning = tuning;
  stateRef.current.viewOpts = viewOpts;
  stateRef.current.isPlaying = isPlaying;
  stateRef.current.speed = speed;
  stateRef.current.loop = loop;
  stateRef.current.onTimeUpdate = onTimeUpdate;

  const rigRef = useRef<DefenderRigInstance | null>(null);
  const stepMarkersRef = useRef<FootworkStepMarkerInput[]>([]);
  const cameraTransitionRef = useRef<{
    active: boolean;
    pos: [number, number, number];
    target: [number, number, number];
  }>({
    active: false,
    pos: CAMERA_PRESETS.broadcast.pos,
    target: CAMERA_PRESETS.broadcast.target,
  });

  // Sync manual scrubber jumps immediately
  useEffect(() => {
    stateRef.current.normalizedTime = scrubTime;
  }, [scrubNonce, scrubTime]);

  // Rebuild hand motion arc trail & exact FK hardwood step-plant decals on clip or tuning changes
  useEffect(() => {
    if (rigRef.current) {
      rigRef.current.rebuildTrail(clip, tuning);
    }
    if (
      (clip.category === 'layup' || clip.category === 'dunk' || clip.category === 'jumpshot') &&
      clip.footwork &&
      tuning.rootMotion
    ) {
      const nextMarkers: FootworkStepMarkerInput[] = [];
      for (const fw of clip.footwork) {
        if (fw.stepNumber === undefined || !fw.foot) continue;
        const stepPose = evaluateClipPose(clip, fw.t, tuning);
        let fx: number;
        let fz: number;
        if (fw.foot === 'Both') {
          const [lx, lz] = computeFootWorldXZ(stepPose, 'Left');
          const [rx, rz] = computeFootWorldXZ(stepPose, 'Right');
          fx = (lx + rx) * 0.5;
          fz = (lz + rz) * 0.5;
        } else {
          const actualFoot: 'Left' | 'Right' = tuning.mirror
            ? fw.foot === 'Left'
              ? 'Right'
              : 'Left'
            : fw.foot;
          [fx, fz] = computeFootWorldXZ(stepPose, actualFoot);
        }
        nextMarkers.push({
          stepNumber: fw.stepNumber,
          t: fw.t,
          x: fx,
          z: fz,
        });
      }
      stepMarkersRef.current = nextMarkers;
    } else {
      stepMarkersRef.current = [];
    }
  }, [clip, tuning]);

  // Smoothly transition camera on preset selection
  useEffect(() => {
    const preset = CAMERA_PRESETS[cameraPreset];
    if (preset) {
      cameraTransitionRef.current = {
        active: true,
        pos: preset.pos,
        target: preset.target,
      };
    }
  }, [cameraPreset, cameraNonce]);

  useImperativeHandle(ref, () => ({
    exportCurrentGLB: async () => {
      if (!rigRef.current) {
        throw new Error('3D Rig is not initialized yet.');
      }
      return exportRigToGLB(
        rigRef.current.exportRoot,
        stateRef.current.clip,
        stateRef.current.tuning,
      );
    },
    exportAllClipsGLB: async (clips?: AnimationClipSpec[]) => {
      if (!rigRef.current) {
        throw new Error('3D Rig is not initialized yet.');
      }
      return exportClipsToGLB(
        rigRef.current.exportRoot,
        clips && clips.length > 0 ? clips : ANIMATION_CLIPS,
        stateRef.current.tuning,
      );
    },
    exportUnityDunksGLB: async () => {
      if (!rigRef.current) {
        throw new Error('3D Rig is not initialized yet.');
      }
      const dunkClips = ANIMATION_CLIPS.filter((c) => c.category === 'dunk');
      return exportClipsToGLB(
        rigRef.current.exportRoot,
        dunkClips,
        stateRef.current.tuning,
        true,
      );
    },
    exportUnityAllGLB: async (clips?: AnimationClipSpec[]) => {
      if (!rigRef.current) {
        throw new Error('3D Rig is not initialized yet.');
      }
      return exportClipsToGLB(
        rigRef.current.exportRoot,
        clips && clips.length > 0 ? clips : ANIMATION_CLIPS,
        { ...stateRef.current.tuning, exportFps: 60 },
        true,
      );
    },
    jumpToCamera: (presetId: CameraPresetId) => {
      const preset = CAMERA_PRESETS[presetId];
      if (preset) {
        cameraTransitionRef.current = {
          active: true,
          pos: preset.pos,
          target: preset.target,
        };
      }
    },
  }));

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setContextError('WebGL2 is unavailable on this display device.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextError('WebGL context was interrupted. Attempting recovery...');
    };
    const onContextRestored = () => {
      setContextError(null);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    // Scene & Warm NBA Broadcast Arena Backdrop + Horizon Fog
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x182338);
    scene.fog = new THREE.FogExp2(0x182338, 0.032);

    // Mandatory Procedural Studio Reflection Environment (RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    // Camera & OrbitControls
    const camera = new THREE.PerspectiveCamera(
      42,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      90,
    );
    camera.position.set(...CAMERA_PRESETS.broadcast.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.broadcast.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 1.6;
    controls.maxDistance = 12.5;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.update();

    // Cancel scripted camera transition immediately when user grabs viewport
    const onControlStart = () => {
      cameraTransitionRef.current.active = false;
    };
    controls.addEventListener('start', onControlStart);

    // 3-Point Warm Arena Stadium Broadcast Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xfff5e4, 0x6b4222, 1.15);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 2.45);
    keyLight.position.set(4.5, 9.2, 4.2);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 22;
    keyLight.shadow.camera.left = -4.5;
    keyLight.shadow.camera.right = 4.5;
    keyLight.shadow.camera.top = 4.5;
    keyLight.shadow.camera.bottom = -4.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    // Golden-hour stadium rim light to pop athlete & hardwood silhouette
    const rimLight = new THREE.DirectionalLight(0xffbe6b, 1.15);
    rimLight.position.set(-4.8, 5.4, -4.6);
    scene.add(rimLight);

    // Balanced courtside sky-bounce fill
    const fillLight = new THREE.DirectionalLight(0xaad2ff, 0.72);
    fillLight.position.set(-2.5, 3.2, 5.2);
    scene.add(fillLight);

    // Build Procedural Textures, Court, Hoop, Basketball, and 22-Bone Defender Rig
    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const textures = createProceduralTextures(maxAnisotropy);
    const court = buildCourtEnvironment(textures, isSoftwareGl);
    scene.add(court.group);

    const rig = buildDefenderRig(textures);
    rigRef.current = rig;
    scene.add(rig.container);
    rig.rebuildTrail(stateRef.current.clip, stateRef.current.tuning);

    // Pre-warm shaders on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Resize Observer
    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Render Loop (Strict GPU rAF vs Software-WebGL afterDraw(tick) fenceSync)
    let disposed = false;
    let frameId = 0;
    let lastNow = performance.now();
    let lastHudSync = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;

      const now = performance.now();
      const dt = Math.min(0.1, (now - lastNow) / 1000);
      lastNow = now;

      const s = stateRef.current;
      if (s.isPlaying) {
        const nextT = s.normalizedTime + (dt * s.speed) / s.clip.durationSec;
        if (nextT >= 1.0) {
          s.normalizedTime = s.loop ? nextT % 1.0 : 1.0;
        } else {
          s.normalizedTime = nextT;
        }
      }

      // Evaluate current biomechanical pose
      const pose = evaluateClipPose(s.clip, s.normalizedTime, s.tuning);
      rig.applyPose(pose, s.clip, s.tuning, s.viewOpts, s.normalizedTime);

      // Update Court Context (Hoop & Basketball)
      court.hoopGroup.visible = s.viewOpts.showContext;
      court.ballMesh.visible = s.viewOpts.showContext;
      court.ballShadow.visible = s.viewOpts.showContext;

      if (s.viewOpts.showContext) {
        court.ballMesh.position.set(pose.ballPos[0], pose.ballPos[1], pose.ballPos[2]);
        court.ballMesh.rotation.x += dt * pose.ballSpin * (s.isPlaying ? s.speed : 0);
        court.ballMesh.rotation.z += dt * pose.ballSpin * 0.45 * (s.isPlaying ? s.speed : 0);
        court.ballShadow.position.set(pose.ballPos[0], 0.006, pose.ballPos[2]);
        const ballHeightScale = Math.max(0.45, 1.1 - pose.ballPos[1] * 0.18);
        court.ballShadow.scale.set(ballHeightScale, ballHeightScale, 1);
      }

      // Update Grounded Player Contact Shadow directly under Hips XZ
      rig.getRootWorldPos(_rootWorld);
      court.playerShadow.position.set(_rootWorld.x, 0.005, _rootWorld.z);
      const jumpLift = Math.max(0, _rootWorld.y - 0.95);
      const shadowScale = Math.max(0.55, 1.05 - jumpLift * 0.32);
      court.playerShadow.scale.set(shadowScale, shadowScale, 1);
      (court.playerShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(
        0.18,
        0.58 - jumpLift * 0.34,
      );

      // Update Translucent Defenders, Rim Flex, Hardwood Bounce Ripple & Step-Plant Markers
      const isOffenseFootwork =
        s.clip.category === 'layup' ||
        s.clip.category === 'dunk' ||
        s.clip.category === 'jumpshot';
      const ghostMode = !s.viewOpts.showContext
        ? 'off'
        : s.clip.category === 'jumpshot'
        ? 'jumpshot'
        : s.clip.category === 'dunk'
        ? 'dunk'
        : s.clip.category === 'layup'
        ? 'layup'
        : s.clip.category === 'dribble'
        ? 'dribble'
        : 'off';
      court.updateTrailingGhost(
        ghostMode,
        _rootWorld,
        s.normalizedTime,
        s.clip.peakTime,
        s.tuning.mirror,
        s.clip.id,
      );
      court.updateDribbleRipple(
        s.viewOpts.showContext &&
          (s.clip.category === 'dribble' ||
            (s.clip.category === 'jumpshot' && Boolean(s.clip.dribbleTrack))),
        pose.ballPos,
      );
      court.updateFootworkMarkers(
        s.viewOpts.showContext && isOffenseFootwork && s.tuning.rootMotion,
        stepMarkersRef.current,
        s.normalizedTime,
      );

      // Smooth damped camera preset transitions
      const camTr = cameraTransitionRef.current;
      if (camTr.active) {
        _targetPos.set(camTr.pos[0], camTr.pos[1], camTr.pos[2]);
        _targetLook.set(camTr.target[0], camTr.target[1], camTr.target[2]);
        const lambda = 7.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetPos.x, lambda, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetPos.y, lambda, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetPos.z, lambda, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLook.x, lambda, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLook.y, lambda, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLook.z, lambda, dt);
        if (
          camera.position.distanceToSquared(_targetPos) < 0.0008 &&
          controls.target.distanceToSquared(_targetLook) < 0.0008
        ) {
          camTr.active = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      // Throttled HUD sync (~22Hz while playing, immediate on changes)
      if (now - lastHudSync > 45) {
        lastHudSync = now;
        let fwLabel = pose.activeFootwork ? pose.activeFootwork.label : null;
        if (fwLabel && s.tuning.mirror) {
          fwLabel = fwLabel
            .replace(/Left/g, '__R__')
            .replace(/Right/g, 'Left')
            .replace(/__R__/g, 'Right');
        }
        s.onTimeUpdate(
          s.normalizedTime,
          pose.inContactWindow,
          pose.activePhase.label,
          fwLabel,
        );
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('start', onControlStart);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      rig.dispose();
      court.dispose();
      textures.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      rigRef.current = null;
    };
  }, []);

  return (
    <div className="relative w-full h-full bg-[#182338]">
      <div ref={mountRef} className="w-full h-full" />
      {contextError && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#182338] p-6 z-20">
          <div className="max-w-md rounded-xl border border-amber-200/20 bg-[#1F2C45] p-6 text-center shadow-2xl">
            <h2 className="font-display text-2xl font-semibold text-amber-50">
              3D Court Viewport Unavailable
            </h2>
            <p className="mt-2 text-sm text-slate-300">{contextError}</p>
          </div>
        </div>
      )}
    </div>
  );
});
