import * as THREE from 'three';
import { buildZipArchive, ZipEntryInput } from '../animation/zipBuilder';
import {
  COMBAT_52_REST_SPECS,
  CombatClipSpec,
  CombatSolvedTrack,
  CombatStageChoreography,
  CombatTuningOptions,
  ComboContinuityMode,
  TimingSidecarJSON,
  UnityStageChoreographyJSON,
  UnityTargetActionJSON,
  UnityWarpEventJSON,
} from './combatRigSpec';
import {
  auditAllCombatClips,
  mirrorLimbCode,
  solveCombatClipTrack,
} from './combatSolver';
import { computeComboContinuityPlan } from './adaptiveContinuity';

/**
 * Pure +90° X rotation basis conversion Three.js -> Blender (det(C) = +1, NO reflection!):
 *   C = [[1, 0,  0],
 *        [0, 0, -1],
 *        [0, 1,  0]]
 *
 * Positions: (x, y, z)_Three -> (x, -z, y)_Blender
 *   Three.js (+X Left, +Y Up, +Z Forward) -> Blender (+X Left, -Y Forward, +Z Up)
 */
export function threePosToBlender(p: [number, number, number]): [number, number, number] {
  return [p[0], -p[2], p[1]];
}

/**
 * Converts a Three.js world-delta unit quaternion q = [qx, qy, qz, qw] into Blender basis
 * via exact matrix conjugation: Qd_blender = C @ Qd_three @ C^T.
 * Because C is a pure +90° X rotation (det = +1), the rotation axis rotates by C:
 *   (qx, qy, qz) -> (qx, -qz, qy) while qw is unchanged.
 * Returns Blender Quaternion [w, x, y, z] order.
 */
export function threeQuatToBlenderWXYZ(
  qThreeXYZW: [number, number, number, number],
): [number, number, number, number] {
  return [qThreeXYZW[3], qThreeXYZW[0], -qThreeXYZW[2], qThreeXYZW[1]];
}

/**
 * Composes top-down Three.js world-delta T-Pose quaternions Qd_three[b] from local
 * T-Pose quaternions tPoseQuatsThree, then transforms them via exact C @ Qd_three @ C^T
 * into Blender world-delta quaternions [w, x, y, z] for all 52 Mixamo bones.
 */
export function computeFrameBlenderWorldDeltaQuats(
  tPoseQuatsThree: Record<string, [number, number, number, number]>,
): Record<string, [number, number, number, number]> {
  const worldThree = new Map<string, THREE.Quaternion>();
  const outBlender: Record<string, [number, number, number, number]> = {};
  const qLocal = new THREE.Quaternion();

  for (const spec of COMBAT_52_REST_SPECS) {
    const lq = tPoseQuatsThree[spec.name] ?? [0, 0, 0, 1];
    qLocal.set(lq[0], lq[1], lq[2], lq[3]).normalize();
    let qWorld: THREE.Quaternion;
    if (spec.parent === null) {
      qWorld = qLocal.clone();
    } else {
      const pq = worldThree.get(spec.parent)!;
      qWorld = pq.clone().multiply(qLocal).normalize();
    }
    worldThree.set(spec.name, qWorld);
    outBlender[spec.name] = threeQuatToBlenderWXYZ([qWorld.x, qWorld.y, qWorld.z, qWorld.w]);
  }
  return outBlender;
}

const STUDIO_DUMMY_Z = 1.18;

function classifySide(
  offsetX: number,
  offsetZ: number,
): 'front' | 'behind' | 'leftFlank' | 'rightFlank' {
  if (Math.abs(offsetX) > Math.abs(offsetZ) + 0.25) {
    return offsetX > 0 ? 'rightFlank' : 'leftFlank';
  }
  return offsetZ > 0 ? 'behind' : 'front';
}

function toUnityWarpEvent(
  frame: number,
  posThree: [number, number, number],
  yawDegThree: number,
  dashFrames: number,
  mirror: boolean,
): UnityWarpEventJSON {
  // Target sits at (0, 0, 1.18) in Three.js (+X Left, +Y Up, +Z Forward).
  // Convert to Unity Left-Handed (+X Right, +Y Up, +Z Forward) relative to target origin:
  const mirrorSign = mirror ? -1 : 1;
  const rx = (posThree[0] - 0) * mirrorSign;
  const ry = posThree[1];
  const rz = posThree[2] - STUDIO_DUMMY_Z;
  const offsetX = r5(-rx);
  const offsetY = r5(ry);
  const offsetZ = r5(rz);
  let yawDeg = r5(-yawDegThree * mirrorSign);
  while (yawDeg > 180) yawDeg -= 360;
  while (yawDeg <= -180) yawDeg += 360;
  return {
    frame,
    side: classifySide(offsetX, offsetZ),
    offsetX,
    offsetY,
    offsetZ,
    yawDeg,
    dashFrames,
    isSkyWarp: offsetY > 0.5,
  };
}

function buildUnityChoreographySidecar(
  track: CombatSolvedTrack,
  tuning: CombatTuningOptions,
  choreographyOverride?: CombatStageChoreography,
): UnityStageChoreographyJSON | undefined {
  const choreo = choreographyOverride ?? track.clip.stageChoreography;
  if (!choreo) return undefined;

  const extraHold = Math.max(0, tuning.impactHoldFrames - 2);
  const mapFrame = (rawFrame: number): number => {
    let shift = 0;
    for (const rawContact of track.clip.contacts) {
      if (rawFrame > rawContact + 2) shift += extraHold;
    }
    return Math.min(track.effectiveTotalFrames, Math.max(0, rawFrame + shift));
  };

  const warps: UnityWarpEventJSON[] = [];
  const startPos: [number, number, number] = choreo.fighterPos ?? [0, 0, 0];
  const startYaw = choreo.fighterYawDeg ?? 0;
  warps.push(toUnityWarpEvent(0, startPos, startYaw, 0, tuning.mirror));

  if (choreo.teleportAtFrame !== undefined && choreo.teleportToPos) {
    warps.push(
      toUnityWarpEvent(
        mapFrame(choreo.teleportAtFrame),
        choreo.teleportToPos,
        choreo.teleportToYawDeg ?? startYaw,
        choreo.dashFrames ?? 0,
        tuning.mirror,
      ),
    );
  }
  if (choreo.secondTeleportAtFrame !== undefined && choreo.secondTeleportToPos) {
    warps.push(
      toUnityWarpEvent(
        mapFrame(choreo.secondTeleportAtFrame),
        choreo.secondTeleportToPos,
        choreo.secondTeleportToYawDeg ?? choreo.teleportToYawDeg ?? startYaw,
        0,
        tuning.mirror,
      ),
    );
  }

  const targetActions: UnityTargetActionJSON[] = (choreo.dummyActions ?? []).map((act) => ({
    contactIndex: act.contactIndex,
    frame: track.effectiveContacts[act.contactIndex] ?? track.effectiveContacts[0] ?? 10,
    action: act.action,
    targetHeightM: r5(act.targetY ?? (act.action === 'spikeDown' ? 0 : 2.35)),
  }));

  return {
    engagementDistanceM: STUDIO_DUMMY_Z,
    warps,
    targetActions,
  };
}

/**
 * Builds the exact per-clip timing JSON sidecar required by Unity 6 Animancer
 * (ZERO Unity AnimationEvents — all hit/cancel/recover & Shunpo warp windows are data-driven).
 */
export function buildTimingSidecar(
  track: CombatSolvedTrack,
  tuning: CombatTuningOptions,
  options?: {
    choreographyOverride?: CombatStageChoreography;
    continuityMode?: ComboContinuityMode;
    adaptiveOverride?: boolean;
  },
): TimingSidecarJSON {
  const mirroredLimbs = track.clip.limbs.map((l) => mirrorLimbCode(l, tuning.mirror));
  const choreography = buildUnityChoreographySidecar(
    track,
    tuning,
    options?.choreographyOverride,
  );
  const rangedVolley =
    track.clip.rangedVolley && track.clip.rangedVolley.length > 0
      ? track.clip.rangedVolley.map((v) => ({
          contactIndex: v.contactIndex,
          frame: track.effectiveContacts[v.contactIndex] ?? track.effectiveContacts[0] ?? 10,
          style: v.style,
          ...(v.hand
            ? {
                hand:
                  tuning.mirror && v.hand !== 'both'
                    ? v.hand === 'L'
                      ? ('R' as const)
                      : ('L' as const)
                    : v.hand,
              }
            : {}),
          arrowCount:
            v.arrowCount ??
            (v.style === 'lichtRegen'
              ? 9
              : v.style === 'gunKataBarrage'
                ? 6
                : v.style === 'heiligCannon'
                  ? 5
                  : v.style === 'rapidStream'
                    ? 4
                    : v.style === 'tripleFan'
                      ? 3
                      : v.style === 'dualCrossShot' || v.style === 'twinCannon'
                        ? 2
                        : 1),
          arcMode:
            v.arcMode ??
            (v.style === 'lichtRegen'
              ? 'skyRain'
              : v.style === 'heiligCannon' || v.style === 'twinCannon'
                ? 'piercingBeam'
                : 'direct'),
          colorHex:
            v.colorHex ??
            (track.clip.weaponMode === 'dualPistols' ? '#f97316' : '#22d3ee'),
        }))
      : undefined;
  return {
    name: track.clip.clipName,
    frames: track.effectiveTotalFrames,
    fps: 60,
    contacts: [...track.effectiveContacts],
    cancel: track.effectiveCancel,
    recover: track.effectiveRecover,
    notes: tuning.mirror ? `${track.clip.notes} [Southpaw mirrored]` : track.clip.notes,
    limbs: mirroredLimbs,
    weaponMode: track.clip.weaponMode ?? 'unarmed',
    styleGroup: track.clip.styleGroup,
    unityRole: track.clip.unityRole,
    ...(options?.continuityMode ? { continuityMode: options.continuityMode } : {}),
    ...(options?.adaptiveOverride ? { adaptiveOverride: true } : {}),
    ...(choreography ? { choreography } : {}),
    ...(rangedVolley ? { rangedVolley } : {}),
  };
}

function r5(v: number): number {
  const n = Math.round(v * 100000) / 100000;
  return Object.is(n, -0) ? 0 : n;
}

/**
 * Generates the self-contained Blender 3.6–4.x Auto-Export Python script:
 * - Builds the exact 52-bone Mixamo Humanoid armature rooted directly at mixamorig:Hips
 *   (NO Ball bone, NO floor Root bone) in a TRUE Palms-Down Mixamo T-Pose rest pose:
 *     +Z Up, -Y Forward, +X Character Left, -X Character Right, feet flush at Z = 0.
 * - Uses exact Three.js -> Blender +90° X basis conversion (det = +1) & EditBone-roll-invariant
 *   pose math:
 *     M_pose[b] = Qd_blender[b] @ M_rest[b]
 *     Root (Hips): L = M_rest[hips]^T @ M_pose[hips], loc = M_rest[hips]^T @ (P_pose[hips] - head_rest[hips])
 *     Child b (parent p): L = (M_pose[p] @ M_rest[p]^T @ M_rest[b])^T @ M_pose[b]
 * - Enforces per-bone quaternion sign continuity every frame (prev.dot(q) < 0 => q = -q).
 * - Bakes real Frame 0..N inclusive at 60 FPS (ZERO dummy Frame-0 T-Pose hack!).
 * - Keys ONLY rotation_quaternion on all 52 bones + location ONLY on mixamorig:Hips (linear interp, no scale).
 * - Exports ONE armature-only .fbx per clip (fbx/<ClipName>.fbx) using exact Unity Humanoid settings,
 *   plus saves a single .blend studio file containing the armature and all actions.
 */
export function generateShonenBlenderScript(
  tracks: CombatSolvedTrack[],
  tuning: CombatTuningOptions,
  packSlug: string,
): string {
  // Serialize 52-bone rest armature specs directly in Blender world space (x, -z, y)
  const boneSpecsPayload = COMBAT_52_REST_SPECS.map((s) => ({
    name: s.name,
    parent: s.parent,
    head: threePosToBlender(s.headThree).map(r5),
    tail: threePosToBlender(s.tailThree).map(r5),
  }));

  const boneNames = COMBAT_52_REST_SPECS.map((s) => s.name);

  // Serialize baked 60 FPS frames (0..N inclusive) for each clip with strict 52-bone sign continuity
  const clipsPayload = tracks.map((track) => {
    const prevWorldBl: Record<string, [number, number, number, number]> = {};
    const framesData = track.frames.map((frame) => {
      const hipsBl = threePosToBlender(frame.hipsPos).map(r5);
      const worldDeltas = computeFrameBlenderWorldDeltaQuats(frame.tPoseQuatsThree);
      // Compact ordered array of 52 [w, x, y, z] quaternions matching BONE_NAMES
      const quats = boneNames.map((bn) => {
        let q = worldDeltas[bn];
        const prev = prevWorldBl[bn];
        if (prev) {
          const dot = prev[0] * q[0] + prev[1] * q[1] + prev[2] * q[2] + prev[3] * q[3];
          if (dot < 0) {
            q = [-q[0], -q[1], -q[2], -q[3]];
          }
        }
        prevWorldBl[bn] = q;
        return [r5(q[0]), r5(q[1]), r5(q[2]), r5(q[3])];
      });
      return [hipsBl, quats];
    });
    return {
      name: track.clip.clipName,
      totalFrames: track.effectiveTotalFrames,
      isLoop: track.clip.isLoop,
      frames: framesData,
    };
  });

  const payloadJson = JSON.stringify({
    packSlug,
    fps: 60,
    mirror: tuning.mirror,
    attackSpeed: tuning.attackSpeed,
    impactHoldFrames: tuning.impactHoldFrames,
    anticipationCoil: tuning.anticipationCoil,
    bones: boneSpecsPayload,
    clips: clipsPayload,
  });

  return `#!/usr/bin/env python3
"""
CourtRig — Shonen Combat Studio (DBZ Budokai Mode)
Blender 3.6–4.x Auto-Export -> Per-Clip Unity 6 Humanoid FBX + Studio .blend

Architecture Guarantees:
  * Exact 52-bone Mixamo Humanoid Armature rooted directly at mixamorig:Hips
    (22 body bones + ALL 30 finger bones, NO Ball bone, NO floor Root bone).
  * TRUE Palms-Down Mixamo T-Pose EditBone rest pose (+Z Up, -Y Forward, +X Left, feet at Z=0).
  * ZERO dummy Frame-0 T-Pose bind hack — Frame 0 is the real first frame (0..N inclusive at 60 FPS).
  * Pure +90° X basis transform C = [[1,0,0],[0,0,-1],[0,1,0]] (det(C) = +1, NO reflection).
  * EditBone-roll-invariant Blender pose conversion:
      M_pose[b] = Qd_blender[b] @ M_rest[b]
      Root (Hips): L = M_rest[hips]^T @ M_pose[hips], loc = M_rest[hips]^T @ (P_pose[hips] - head_rest[hips])
      Child b (parent p): L = (M_pose[p] @ M_rest[p]^T @ M_rest[b])^T @ M_pose[b]
  * Per-bone quaternion sign continuity enforced every frame (prev.dot(q) < 0 -> q = -q).
  * Keys ONLY rotation_quaternion on all 52 bones and location ONLY on mixamorig:Hips (linear, no scale).
  * Exports ONE armature-only .fbx per clip into ./fbx/<ClipName>.fbx + Studio .blend file.

Usage:
  Option A (Headless CLI):
      blender --background --python 01_Blender_Export_ShonenCombat_FBX.py
  Option B (Blender UI):
      Scripting tab -> Open this script -> Run Script (Alt+P).
"""

import json
import os
import bpy
from mathutils import Matrix, Quaternion, Vector

PACK_DATA = json.loads(r'''${payloadJson}''')


def resolve_output_dir():
    try:
        script_path = os.path.abspath(__file__)
        if os.path.exists(script_path):
            return os.path.dirname(script_path)
    except NameError:
        pass
    if bpy.data.filepath:
        return os.path.dirname(os.path.abspath(bpy.data.filepath))
    return os.path.join(os.path.expanduser("~"), "ShonenCombat_FBX_Export")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = int(PACK_DATA["fps"])
    scene.render.fps_base = 1.0
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0


def build_mixamo_52_armature():
    arm_data = bpy.data.armatures.new("ShonenFighter_Mixamo52_Data")
    arm_obj = bpy.data.objects.new("Armature", arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    arm_obj.select_set(True)

    bpy.ops.object.mode_set(mode='EDIT')
    edit_bones = arm_data.edit_bones
    eb_map = {}

    for b in PACK_DATA["bones"]:
        eb = edit_bones.new(b["name"])
        eb.head = Vector(b["head"])
        tail_v = Vector(b["tail"])
        if (tail_v - eb.head).length < 1e-4:
            tail_v = eb.head + Vector((0.0, 0.0, 0.05))
        eb.tail = tail_v
        eb.use_deform = True
        eb.use_connect = False

        # Set clean deterministic rest-pose roll (Palms-Down Mixamo T-Pose)
        name = b["name"]
        if any(k in name for k in ("LeftArm", "LeftForeArm", "LeftHand", "LeftShoulder")):
            eb.align_roll(Vector((0.0, 0.0, 1.0)))
        elif any(k in name for k in ("RightArm", "RightForeArm", "RightHand", "RightShoulder")):
            eb.align_roll(Vector((0.0, 0.0, 1.0)))
        else:
            eb.align_roll(Vector((0.0, -1.0, 0.0)))

        eb_map[b["name"]] = eb

    for b in PACK_DATA["bones"]:
        if b["parent"] is not None:
            eb_map[b["name"]].parent = eb_map[b["parent"]]

    # Capture exact rest matrices M_rest[b] and rest heads head_rest[b] directly from EditBones
    m_rest = {}
    head_rest = {}
    parent_map = {}
    for b in PACK_DATA["bones"]:
        eb = eb_map[b["name"]]
        m_rest[b["name"]] = eb.matrix.to_3x3().copy()
        head_rest[b["name"]] = eb.head.copy()
        parent_map[b["name"]] = b["parent"]

    bpy.ops.object.mode_set(mode='OBJECT')

    # Ensure every PoseBone uses QUATERNION rotation mode
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = 'QUATERNION'
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)

    return arm_obj, m_rest, head_rest, parent_map


def set_linear_fcurves(action):
    # Compatible with Blender 3.6–4.3 and 4.4+ layered actions
    fcurves = []
    if hasattr(action, "fcurves"):
        fcurves = list(action.fcurves)
    elif hasattr(action, "layers"):
        for layer in action.layers:
            for strip in layer.strips:
                for bag in getattr(strip, "channelbags", []):
                    fcurves.extend(bag.fcurves)
    for fc in fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = 'LINEAR'


def bake_action_for_clip(arm_obj, clip_data, bone_names, m_rest, head_rest, parent_map):
    clip_name = clip_data["name"]
    total_frames = int(clip_data["totalFrames"])
    frames = clip_data["frames"]

    action = bpy.data.actions.new(name=clip_name)
    action.use_fake_user = True
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    arm_obj.animation_data.action = action

    scene = bpy.context.scene
    scene.frame_start = 0
    scene.frame_end = total_frames

    prev_local_q = {}

    for f_idx, frame_tuple in enumerate(frames):
        hips_pos = Vector(frame_tuple[0])
        qd_list = frame_tuple[1]

        m_pose = {}
        for b_idx, b_name in enumerate(bone_names):
            qw, qx, qy, qz = qd_list[b_idx]
            qd_mat = Quaternion((qw, qx, qy, qz)).normalized().to_matrix()
            m_pose[b_name] = qd_mat @ m_rest[b_name]

        for b_name in bone_names:
            pb = arm_obj.pose.bones[b_name]
            p_name = parent_map[b_name]
            if p_name is None:
                # Root bone (mixamorig:Hips):
                #   L = M_rest[hips]^T @ M_pose[hips]
                #   loc = M_rest[hips]^T @ (P_pose[hips] - head_rest[hips])
                l_mat = m_rest[b_name].transposed() @ m_pose[b_name]
                q_local = l_mat.to_quaternion().normalized()
                loc_local = m_rest[b_name].transposed() @ (hips_pos - head_rest[b_name])
                pb.location = loc_local
            else:
                # Child bone b with parent p (invariant to EditBone roll):
                #   L = (M_pose[p] @ M_rest[p]^T @ M_rest[b])^T @ M_pose[b]
                ref_mat = m_pose[p_name] @ m_rest[p_name].transposed() @ m_rest[b_name]
                l_mat = ref_mat.transposed() @ m_pose[b_name]
                q_local = l_mat.to_quaternion().normalized()

            # Enforce quaternion sign continuity every frame (prev.dot(q) < 0 -> q = -q)
            if b_name in prev_local_q and prev_local_q[b_name].dot(q_local) < 0.0:
                q_local = -q_local
            prev_local_q[b_name] = q_local.copy()

            pb.rotation_quaternion = q_local
            pb.keyframe_insert(data_path="rotation_quaternion", frame=f_idx)
            if p_name is None:
                pb.keyframe_insert(data_path="location", frame=f_idx)

    set_linear_fcurves(action)
    return action


def export_single_clip_fbx(arm_obj, action, total_frames, filepath):
    scene = bpy.context.scene
    scene.frame_start = 0
    scene.frame_end = total_frames
    arm_obj.animation_data.action = action

    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.select_all(action='DESELECT')
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj

    bpy.ops.export_scene.fbx(
        filepath=filepath,
        use_selection=True,
        object_types={'ARMATURE'},
        add_leaf_bones=False,
        use_armature_deform_only=False,
        bake_anim=True,
        bake_anim_use_all_bones=True,
        bake_anim_use_nla_strips=False,
        bake_anim_use_all_actions=False,
        bake_anim_force_startend_keying=True,
        bake_anim_step=1.0,
        bake_anim_simplify_factor=0.0,
        axis_forward='-Z',
        axis_up='Y',
        apply_unit_scale=True,
        apply_scale_options='FBX_SCALE_UNITS',
        primary_bone_axis='Y',
        secondary_bone_axis='X',
    )


def main():
    out_dir = resolve_output_dir()
    fbx_dir = os.path.join(out_dir, "fbx")
    os.makedirs(fbx_dir, exist_ok=True)

    clear_scene()
    arm_obj, m_rest, head_rest, parent_map = build_mixamo_52_armature()
    bone_names = [b["name"] for b in PACK_DATA["bones"]]

    actions = []
    clips = PACK_DATA["clips"]
    print(f"[CourtRig Shonen] Building & exporting {len(clips)} Unity Humanoid FBX clips (52 Mixamo bones, 60 FPS)...")

    for idx, clip_data in enumerate(clips, start=1):
        action = bake_action_for_clip(arm_obj, clip_data, bone_names, m_rest, head_rest, parent_map)
        actions.append((action, int(clip_data["totalFrames"])))
        fbx_path = os.path.join(fbx_dir, f"{clip_data['name']}.fbx")
        export_single_clip_fbx(arm_obj, action, int(clip_data["totalFrames"]), fbx_path)
        print(f"  [{idx:02d}/{len(clips):02d}] Exported -> {fbx_path} (frames 0..{clip_data['totalFrames']})")

    # Point armature at first action and save a single studio .blend with all actions intact
    if actions:
        arm_obj.animation_data.action = actions[0][0]
        bpy.context.scene.frame_start = 0
        bpy.context.scene.frame_end = actions[0][1]
        bpy.context.scene.frame_set(0)

    blend_path = os.path.join(out_dir, f"ShonenCombat_Studio_{PACK_DATA['packSlug']}.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print(f"[CourtRig Shonen] Saved studio .blend -> {blend_path}")
    print(f"[CourtRig Shonen] DONE! Copy ./fbx/*.fbx into Unity: Assets/Animations/HandToHand/ShonenStudio/")


if __name__ == "__main__":
    main()
`;
}

/**
 * Generates the folder-scoped Unity 6 Humanoid ModelImporter script.
 * Scoped STRICTLY to Assets/Animations/HandToHand/ShonenStudio/ so it never collides
 * with any other importers in the user's Unity project.
 * ZERO Frame-0 trimming and ZERO injected AnimationEvents!
 */
export function generateShonenUnityImporterCs(): string {
  return `// ============================================================================
// CourtRig — Shonen Combat Studio (DBZ Budokai Mode)
// Unity 6 Humanoid + Animancer Auto-Importer
//
// Install Path:
//   Assets/Animations/HandToHand/ShonenStudio/Editor/ShonenCombatUnityImporter.cs
//
// Scope Guarantee:
//   Acts ONLY on FBX assets located under:
//     Assets/Animations/HandToHand/ShonenStudio/
//   Will NEVER touch or conflict with other folders/importers in your project.
// ============================================================================
#if UNITY_EDITOR
using System;
using System.IO;
using UnityEditor;
using UnityEngine;

namespace ShonenCombatStudio.Editor
{
    public sealed class ShonenCombatUnityImporter : AssetPostprocessor
    {
        private const string TargetFolderPrefix = "Assets/Animations/HandToHand/ShonenStudio/";

        private bool IsTargetShonenFbx()
        {
            if (string.IsNullOrEmpty(assetPath))
                return false;

            string normalized = assetPath.Replace('\\\\', '/');
            return normalized.StartsWith(TargetFolderPrefix, StringComparison.OrdinalIgnoreCase)
                && normalized.EndsWith(".fbx", StringComparison.OrdinalIgnoreCase);
        }

        private static bool IsLoopingClipName(string stem)
        {
            return stem.IndexOf("Idle", StringComparison.OrdinalIgnoreCase) >= 0
                || stem.IndexOf("Block", StringComparison.OrdinalIgnoreCase) >= 0
                || stem.IndexOf("Guard", StringComparison.OrdinalIgnoreCase) >= 0
                || stem.IndexOf("Loop", StringComparison.OrdinalIgnoreCase) >= 0;
        }

        private void OnPreprocessModel()
        {
            if (!IsTargetShonenFbx())
                return;

            var importer = assetImporter as ModelImporter;
            if (importer == null)
                return;

            // Rig: Humanoid with auto-mapped 52-bone Mixamo skeleton
            importer.animationType = ModelImporterAnimationType.Human;
            importer.avatarSetup = ModelImporterAvatarSetup.CreateFromThisModel;
            importer.autoGenerateAvatarMappingIfUnspecified = true;

            // CRITICAL: preserves clavicle/shoulder translation follow-through on fists!
            HumanDescription hd = importer.humanDescription;
            hd.hasTranslationDoF = true;
            importer.humanDescription = hd;

            // Clean armature-only import (no junk materials, cameras, or lights)
            importer.materialImportMode = ModelImporterMaterialImportMode.None;
            importer.importCameras = false;
            importer.importLights = false;
            importer.importBlendShapes = false;
            importer.importVisibility = false;
        }

        private void OnPreprocessAnimation()
        {
            if (!IsTargetShonenFbx())
                return;

            var importer = assetImporter as ModelImporter;
            if (importer == null)
                return;

            importer.animationCompression = ModelImporterAnimationCompression.Optimal;
            importer.animationRotationError = 0.25f;
            importer.animationPositionError = 0.25f;
            importer.resampleCurves = true;

            string clipStem = Path.GetFileNameWithoutExtension(assetPath);
            bool shouldLoop = IsLoopingClipName(clipStem);

            ModelImporterClipAnimation[] clips = importer.clipAnimations;
            if (clips == null || clips.Length == 0)
            {
                clips = importer.defaultClipAnimations;
            }

            if (clips == null || clips.Length == 0)
                return;

            for (int i = 0; i < clips.Length; i++)
            {
                var c = clips[i];

                // Clip name = exact filename stem (no Frame 0 trimming!)
                c.name = clips.Length == 1 ? clipStem : c.name;

                // Loop ONLY for Idle / Guard / Block / Loop clips
                c.loopTime = shouldLoop;
                c.loopPose = shouldLoop;
                c.cycleOffset = 0f;

                // In-place controller-owned motion: lock all root transform channels
                c.lockRootRotation = true;
                c.lockRootHeightY = true;
                c.lockRootPositionXZ = true;
                c.keepOriginalOrientation = true;
                c.keepOriginalPositionY = true;
                c.keepOriginalPositionXZ = true;

                // ZERO AnimationEvents (Animancer + timing/*.json owns hit/cancel/recover windows)
                c.events = Array.Empty<AnimationEvent>();

                clips[i] = c;
            }

            importer.clipAnimations = clips;
        }
    }
}
#endif
`;
}

/**
 * Generates the drop-in Unity 6 runtime C# driver (ShonenWarpChoreographyDriver.cs)
 * that executes Shunpo / Instant Transmission teleports, flank warps, sky-launches,
 * mid-air juggles, and meteor floor spikes directly from timing/<ClipName>.json!
 * Zero external dependencies — parses JSON with Unity's built-in JsonUtility.
 */
export function generateShonenWarpDriverCs(): string {
  return `// ============================================================================
// CourtRig — Shonen Combat Studio
// Unity 6 Runtime Shunpo / Instant Transmission & Sky-Launch Choreography Driver
//
// Install Path:
//   Assets/Animations/HandToHand/ShonenStudio/Runtime/ShonenWarpChoreographyDriver.cs
//
// Zero External Dependencies:
//   Uses Unity's built-in JsonUtility to read any timing/<ClipName>.json exported
//   from CourtRig. Works seamlessly with Animancer OR Unity Animator!
//
// Quick Usage with Animancer:
//   var state = animancer.Play(clip, 0.06f);
//   warpDriver.BeginClip(timingJsonTextAsset, enemyTransform);
//   // In Update():
//   warpDriver.EvaluateFrame(state.Time * 60f);
// ============================================================================
using System;
using UnityEngine;
using UnityEngine.Events;

namespace ShonenCombatStudio.Runtime
{
    [Serializable]
    public struct UnityWarpEventData
    {
        public int frame;
        public string side;
        public float offsetX;
        public float offsetY;
        public float offsetZ;
        public float yawDeg;
        public int dashFrames;
        public bool isSkyWarp;
    }

    [Serializable]
    public struct UnityTargetActionData
    {
        public int contactIndex;
        public int frame;
        public string action; // "launchSky" | "airJuggle" | "spikeDown"
        public float targetHeightM;
    }

    [Serializable]
    public struct UnityStageChoreographyData
    {
        public float engagementDistanceM;
        public UnityWarpEventData[] warps;
        public UnityTargetActionData[] targetActions;
    }

    [Serializable]
    public struct UnityArrowVolleyData
    {
        public int contactIndex;
        public int frame;
        public string style;
        public int arrowCount;
        public string colorHex;
    }

    [Serializable]
    public sealed class ShonenClipTimingData
    {
        public string name;
        public int frames;
        public int fps;
        public int[] contacts;
        public int cancel;
        public int recover;
        public string notes;
        public string[] limbs;
        public string weaponMode;
        public string styleGroup;
        public string unityRole;
        public UnityStageChoreographyData choreography;
        public UnityArrowVolleyData[] rangedVolley;

        public bool HasChoreography =>
            choreography.warps != null && choreography.warps.Length > 0;

        public bool HasRangedVolley =>
            rangedVolley != null && rangedVolley.Length > 0;
    }

    [Serializable] public sealed class WarpBurstUnityEvent : UnityEvent<Vector3, Vector3, bool> { }
    [Serializable] public sealed class HitContactUnityEvent : UnityEvent<int, string> { }
    [Serializable] public sealed class TargetLaunchUnityEvent : UnityEvent<float> { }
    [Serializable] public sealed class ArrowVolleyUnityEvent : UnityEvent<string, int, string> { }

    public sealed class ShonenWarpChoreographyDriver : MonoBehaviour
    {
        [Header("Scene References")]
        [Tooltip("Root transform of the player/fighter (defaults to this.transform).")]
        public Transform fighterRoot;

        [Tooltip("Enemy / sparring target transform to teleport around and launch.")]
        public Transform currentTarget;

        [Tooltip("Scales the exported 1.18m strike radius to match your game's character scale.")]
        public float distanceScale = 1.0f;

        [Tooltip("If true, locks the combo's forward engagement axis on BeginClip so behind/flank warps stay consistent across a 5-hit chain.")]
        public bool lockChainEngagementBasis = true;

        [Header("Events (Wire VFX, SFX, Hitboxes & Enemy Knockup Here)")]
        [Tooltip("(departureWorldPos, arrivalWorldPos, isSkyWarp)")]
        public WarpBurstUnityEvent onShunpoWarp = new WarpBurstUnityEvent();

        [Tooltip("(contactIndex, limbCode: RH/LH/RF/LF/RK/LK)")]
        public HitContactUnityEvent onHitContact = new HitContactUnityEvent();

        [Tooltip("(targetSkyHeightMeters) — Launch target upward into the air!")]
        public TargetLaunchUnityEvent onTargetLaunchSky = new TargetLaunchUnityEvent();

        [Tooltip("(targetSkyHeightMeters) — Keep target suspended / bounce mid-air!")]
        public TargetLaunchUnityEvent onTargetAirJuggle = new TargetLaunchUnityEvent();

        [Tooltip("Slam target downward into the ground with crater shockwave!")]
        public UnityEvent onTargetSpikeDown = new UnityEvent();

        [Tooltip("(style: single/tripleFan/rapidStream/lichtRegen/heiligCannon, arrowCount, colorHex) — Spawn Quincy Reishi arrows!")]
        public ArrowVolleyUnityEvent onArrowVolleyFired = new ArrowVolleyUnityEvent();

        private ShonenClipTimingData _activeTiming;
        private Vector3 _anchorGroundPos;
        private Quaternion _engagementRot = Quaternion.identity;
        private bool _hasAnchor;
        private int _lastWarpIndex = -1;
        private bool[] _firedContacts;
        private bool[] _firedTargetActions;
        private bool[] _firedVolleys;
        private Vector3 _lastWorldPos;

        private void Awake()
        {
            if (fighterRoot == null) fighterRoot = transform;
        }

        /// <summary>
        /// Call at the start of a new combo chain (e.g. Link 1) to lock the world-space
        /// fighter-to-target axis for all 5 links of the teleport combo.
        /// </summary>
        public void ResetComboAnchor(Transform target)
        {
            currentTarget = target;
            _hasAnchor = false;
            if (fighterRoot == null) fighterRoot = transform;
            if (target == null) return;

            _anchorGroundPos = new Vector3(target.position.x, fighterRoot.position.y, target.position.z);
            Vector3 flatToTarget = target.position - fighterRoot.position;
            flatToTarget.y = 0f;
            _engagementRot = flatToTarget.sqrMagnitude > 0.0001f
                ? Quaternion.LookRotation(flatToTarget.normalized, Vector3.up)
                : fighterRoot.rotation;
            _hasAnchor = true;
            _lastWorldPos = fighterRoot.position;
        }

        /// <summary>
        /// Begins driving choreography & hit events for one exported clip timing JSON.
        /// </summary>
        public ShonenClipTimingData BeginClip(TextAsset timingJson, Transform target, bool resetAnchor = false)
        {
            if (timingJson == null) return null;
            var parsed = JsonUtility.FromJson<ShonenClipTimingData>(timingJson.text);
            BeginClip(parsed, target, resetAnchor);
            return parsed;
        }

        public void BeginClip(ShonenClipTimingData timing, Transform target, bool resetAnchor = false)
        {
            _activeTiming = timing;
            if (target != null) currentTarget = target;
            if (fighterRoot == null) fighterRoot = transform;

            if (resetAnchor || !_hasAnchor || !lockChainEngagementBasis)
            {
                ResetComboAnchor(currentTarget);
            }

            _lastWarpIndex = -1;
            int contactCount = timing?.contacts != null ? timing.contacts.Length : 0;
            int actionCount = timing != null && timing.HasChoreography && timing.choreography.targetActions != null
                ? timing.choreography.targetActions.Length
                : 0;
            int volleyCount = timing != null && timing.HasRangedVolley
                ? timing.rangedVolley.Length
                : 0;
            _firedContacts = new bool[contactCount];
            _firedTargetActions = new bool[actionCount];
            _firedVolleys = new bool[volleyCount];

            EvaluateFrame(0f);
        }

        /// <summary>
        /// Helper for Animator/Animancer normalized time [0..1].
        /// </summary>
        public void EvaluateNormalizedTime(float normalizedTime01)
        {
            if (_activeTiming == null) return;
            EvaluateFrame(Mathf.Clamp01(normalizedTime01) * Mathf.Max(1, _activeTiming.frames));
        }

        /// <summary>
        /// Call every frame with current clip frame at 60 FPS (e.g., animancerState.Time * 60f).
        /// </summary>
        public void EvaluateFrame(float frame60Fps)
        {
            if (_activeTiming == null || fighterRoot == null) return;

            // 1. Evaluate Warp / Dash Stage Choreography around currentTarget
            if (_activeTiming.HasChoreography && _hasAnchor)
            {
                var warps = _activeTiming.choreography.warps;
                int activeIdx = 0;
                for (int i = 0; i < warps.Length; i++)
                {
                    if (frame60Fps >= warps[i].frame) activeIdx = i;
                }

                var w = warps[activeIdx];
                Vector3 targetPos = ComputeWorldPos(w);
                Quaternion targetRot = _engagementRot * Quaternion.Euler(0f, w.yawDeg, 0f);

                if (w.dashFrames > 0 && activeIdx > 0)
                {
                    var prevW = warps[activeIdx - 1];
                    float u = Mathf.Clamp01((frame60Fps - w.frame) / w.dashFrames);
                    float smooth = u * u * (3f - 2f * u);
                    targetPos = Vector3.Lerp(ComputeWorldPos(prevW), targetPos, smooth);
                    Quaternion prevRot = _engagementRot * Quaternion.Euler(0f, prevW.yawDeg, 0f);
                    targetRot = Quaternion.Slerp(prevRot, targetRot, smooth);
                }

                bool didWarpJump = activeIdx != _lastWarpIndex && _lastWarpIndex >= 0 && w.dashFrames <= 0;
                if (didWarpJump || (_lastWarpIndex < 0 && Vector3.Distance(_lastWorldPos, targetPos) > 0.65f))
                {
                    onShunpoWarp?.Invoke(_lastWorldPos, targetPos, w.isSkyWarp);
                }

                fighterRoot.SetPositionAndRotation(targetPos, targetRot);
                _lastWorldPos = targetPos;
                _lastWarpIndex = activeIdx;
            }

            // 2. Fire Data-Driven Contact Events (Zero AnimationEvents required!)
            if (_activeTiming.contacts != null)
            {
                for (int i = 0; i < _activeTiming.contacts.Length; i++)
                {
                    if (!_firedContacts[i] && frame60Fps >= _activeTiming.contacts[i])
                    {
                        _firedContacts[i] = true;
                        string limb = (_activeTiming.limbs != null && _activeTiming.limbs.Length > 0)
                            ? _activeTiming.limbs[Mathf.Min(i, _activeTiming.limbs.Length - 1)]
                            : "RH";
                        onHitContact?.Invoke(i, limb);
                    }
                }
            }

            // 3. Fire Target Sky-Launch / Mid-Air Juggle / Meteor Floor-Spike Actions
            if (_activeTiming.HasChoreography && _activeTiming.choreography.targetActions != null)
            {
                var acts = _activeTiming.choreography.targetActions;
                for (int i = 0; i < acts.Length; i++)
                {
                    if (!_firedTargetActions[i] && frame60Fps >= acts[i].frame)
                    {
                        _firedTargetActions[i] = true;
                        switch (acts[i].action)
                        {
                            case "launchSky":
                                onTargetLaunchSky?.Invoke(acts[i].targetHeightM);
                                break;
                            case "airJuggle":
                                onTargetAirJuggle?.Invoke(acts[i].targetHeightM);
                                break;
                            case "spikeDown":
                                onTargetSpikeDown?.Invoke();
                                break;
                        }
                    }
                }
            }

            // 4. Fire Ranged Quincy Reishi Arrow Volley Events
            if (_activeTiming.HasRangedVolley && _firedVolleys != null)
            {
                var volleys = _activeTiming.rangedVolley;
                for (int i = 0; i < volleys.Length; i++)
                {
                    if (!_firedVolleys[i] && frame60Fps >= volleys[i].frame)
                    {
                        _firedVolleys[i] = true;
                        onArrowVolleyFired?.Invoke(volleys[i].style, volleys[i].arrowCount, volleys[i].colorHex);
                    }
                }
            }
        }

        private Vector3 ComputeWorldPos(UnityWarpEventData w)
        {
            Vector3 localOffset = new Vector3(w.offsetX * distanceScale, w.offsetY, w.offsetZ * distanceScale);
            return _anchorGroundPos + (_engagementRot * localOffset);
        }

        /// <summary>
        /// Locks a katana prefab onto a Mixamo Humanoid's RightHand bone with the exact grip
        /// alignment used by CourtRig's persistent Katana IK handle (blade along +Z, cutting edge -Y).
        /// </summary>
        public static void AttachKatanaToRightHand(Animator humanoidAnimator, Transform katanaRoot)
        {
            if (humanoidAnimator == null || katanaRoot == null) return;
            Transform rightHand = humanoidAnimator.GetBoneTransform(HumanBodyBones.RightHand);
            if (rightHand == null) return;
            katanaRoot.SetParent(rightHand, worldPositionStays: false);
            katanaRoot.localPosition = new Vector3(0.0f, 0.085f, 0.025f);
            katanaRoot.localRotation = Quaternion.Euler(0f, 0f, 90f);
        }

        /// <summary>
        /// Locks a Quincy Reishi Spirit Bow prefab onto a Mixamo Humanoid's LeftHand bone
        /// (orthodox bow hand; pass HumanBodyBones.RightHand for southpaw mirrored exports).
        /// </summary>
        public static void AttachReishiBowToLeftHand(
            Animator humanoidAnimator,
            Transform bowRoot,
            bool southpawMirrored = false)
        {
            if (humanoidAnimator == null || bowRoot == null) return;
            Transform bowHand = humanoidAnimator.GetBoneTransform(
                southpawMirrored ? HumanBodyBones.RightHand : HumanBodyBones.LeftHand);
            if (bowHand == null) return;
            bowRoot.SetParent(bowHand, worldPositionStays: false);
            bowRoot.localPosition = new Vector3(0.0f, 0.06f, 0.02f);
            bowRoot.localRotation = Quaternion.identity;
        }
    }
}
`;
}

/**
 * Generates CombatIntegration_Snippet.txt showing exact C# MeleeStyle arrays
 * for EVERY exported styleGroup (including all Teleport/Warp & Flashy combos),
 * CombatHeavyTiming ClipTiming.AtContact(...) entries, and ShonenWarpChoreographyDriver wiring.
 */
export function generateCombatIntegrationSnippet(
  tracks: CombatSolvedTrack[],
  tuning: CombatTuningOptions,
): string {
  const smash = tracks.filter((t) => t.clip.unityRole === 'smash').map((t) => t.clip.clipName);
  const finisher = tracks.filter((t) => t.clip.unityRole === 'finisher').map((t) => t.clip.clipName);
  const launcher = tracks.filter((t) => t.clip.unityRole === 'launcher').map((t) => t.clip.clipName);
  const dashAttack = tracks.filter((t) => t.clip.unityRole === 'dashAttack').map((t) => t.clip.clipName);
  const airSmash = tracks.filter((t) => t.clip.unityRole === 'airSmash').map((t) => t.clip.clipName);

  const formatArr = (label: string, items: string[]) => {
    if (items.length === 0) return `    ${label} = Array.Empty<AnimationClip>(),`;
    const body = items.map((name) => `        LoadClip("${name}"),`).join('\n');
    return `    ${label} = new[]\n    {\n${body}\n    },`;
  };

  const timingEntries = tracks
    .filter((t) => !t.clip.isLoop)
    .map((t) => {
      const sidecar = buildTimingSidecar(t, tuning);
      const primaryContact = sidecar.contacts[0] ?? 10;
      const limbList = sidecar.limbs.map((l) => `"${l}"`).join(', ');
      const tags: string[] = [];
      if (sidecar.contacts.length > 1) {
        tags.push(`multi-hit: [${sidecar.contacts.join(', ')}]`);
      }
      if (sidecar.choreography) {
        const warpFrames = sidecar.choreography.warps.map((w) => `${w.side}@f${w.frame}`).join('->');
        tags.push(`warps: ${warpFrames}`);
      }
      const comment = tags.length > 0 ? ` // ${tags.join(' | ')}` : '';
      return `    ["${sidecar.name}"] = ClipTiming.AtContact(frames: ${sidecar.frames}, contact: ${primaryContact}, cancel: ${sidecar.cancel}, recover: ${sidecar.recover}, limbs: new[] { ${limbList} }),${comment}`;
    })
    .join('\n');

  const lines: string[] = [
    '// ============================================================================',
    '// CourtRig — Shonen Combat Studio',
    '// Unity 6 Animancer + Humanoid + Warp Choreography Integration Snippet',
    `// Exported Clips: ${tracks.length} | Stance: ${tuning.mirror ? 'Southpaw (Mirrored)' : 'Orthodox'} | Speed: ${tuning.attackSpeed.toFixed(2)}x | Hit-Stop: ${tuning.impactHoldFrames}f`,
    '// ============================================================================',
    '',
    '// 1. MeleeStyle AnimationClip Arrays (folder: Assets/Animations/HandToHand/ShonenStudio/)',
    '// ----------------------------------------------------------------------------',
  ];

  // Dynamically emit a clean MeleeStyle block for EVERY styleGroup present in the export!
  const styleGroupOrder: string[] = [];
  for (const t of tracks) {
    if (t.clip.isLoop) continue;
    if (!styleGroupOrder.includes(t.clip.styleGroup)) {
      styleGroupOrder.push(t.clip.styleGroup);
    }
  }

  for (const group of styleGroupOrder) {
    const groupTracks = tracks.filter((t) => t.clip.styleGroup === group && !t.clip.isLoop);
    if (groupTracks.length === 0) continue;
    const gAll = groupTracks.map((t) => t.clip.clipName);
    const gRush = groupTracks.filter((t) => t.clip.unityRole === 'rush' || t.clip.unityRole === 'dashAttack').map((t) => t.clip.clipName);
    const gSmash = groupTracks.filter((t) => t.clip.unityRole === 'smash' || t.clip.unityRole === 'airSmash').map((t) => t.clip.clipName);
    const gFin = groupTracks.filter((t) => t.clip.unityRole === 'finisher').map((t) => t.clip.clipName);
    const gLaunch = groupTracks.find((t) => t.clip.unityRole === 'launcher')?.clip.clipName ?? launcher[0];
    const gDash = groupTracks.find((t) => t.clip.unityRole === 'dashAttack')?.clip.clipName ?? dashAttack[0];
    const gAir = groupTracks.find((t) => t.clip.unityRole === 'airSmash')?.clip.clipName ?? airSmash[0];
    const varName = group.charAt(0).toLowerCase() + group.slice(1) + 'Style';

    lines.push(
      `var ${varName} = new MeleeStyle`,
      '{',
      `    styleName = "${group}",`,
      formatArr('rush', gRush.length > 0 ? gRush : gAll),
      formatArr('smash', gSmash.length > 0 ? gSmash : smash),
      formatArr('finisher', gFin.length > 0 ? gFin : finisher),
      `    launcher = ${gLaunch ? `LoadClip("${gLaunch}")` : 'null'},`,
      `    dashAttack = ${gDash ? `LoadClip("${gDash}")` : 'null'},`,
      `    airSmash = ${gAir ? `LoadClip("${gAir}")` : 'null'},`,
      '};',
      '',
    );
  }

  lines.push(
    '// 2. CombatHeavyTiming Table — ClipTiming.AtContact(...) (60 FPS baked frames)',
    '//    Full warp & sky-launch data is in timing/<ClipName>.json (Unity JsonUtility ready)',
    '// ----------------------------------------------------------------------------',
    'public static readonly Dictionary<string, ClipTiming> ShonenStudioTimings = new()',
    '{',
    timingEntries,
    '};',
    '',
    '// 3. Animancer + ShonenWarpChoreographyDriver Playback (runtimeAnimatorController = null)',
    '// ----------------------------------------------------------------------------',
    '// var state = animancer.Play(clip, fadeDuration: 0.06f);',
    '// warpDriver.BeginClip(timingJsonAsset, targetEnemy, resetAnchor: isFirstLinkOfCombo);',
    '// // In Update():',
    '// warpDriver.EvaluateFrame(state.Time * 60f);',
    '// // Trigger hitboxes via warpDriver.onHitContact, Shunpo VFX via onShunpoWarp,',
    '// // enemy launch/juggle/spike via onTargetLaunchSky / onTargetAirJuggle / onTargetSpikeDown.',
    '',
  );

  return lines.join('\n');
}

/**
 * Generates a plain-text 5-point Physics & Chain Continuity QA report for the exported pack.
 */
export function generateShonenQAReport(
  clips: CombatClipSpec[],
  allClips: CombatClipSpec[],
  tuning: CombatTuningOptions,
): string {
  const allAudits = auditAllCombatClips(allClips, tuning);
  const clipSet = new Set(clips.map((c) => c.id));
  const results = allAudits.filter((a) => clipSet.has(a.clipId));
  const passCount = results.filter((r) => r.passed).length;

  const lines: string[] = [
    '================================================================================',
    'COURTRIG — SHONEN COMBAT STUDIO (DBZ BUDOKAI MODE) 5-POINT QA AUDIT REPORT',
    '================================================================================',
    `Clips Audited: ${results.length}   |   Passed: ${passCount}/${results.length}`,
    `Stance: ${tuning.mirror ? 'Southpaw (Mirrored)' : 'Orthodox'}   |   Hit-Stop: ${tuning.impactHoldFrames}f   |   Coil: ${tuning.anticipationCoil.toFixed(2)}x   |   Speed: ${tuning.attackSpeed.toFixed(2)}x`,
    'Skeleton: 52-bone Mixamo Humanoid (22 Body + 30 Fingers, rooted at mixamorig:Hips, 1.75m, Palms-Down T-Pose)',
    '--------------------------------------------------------------------------------',
    'Criteria:',
    '  1. Planted foot slide <= 0.15 cm & floor clearance y >= 0.0 m',
    '  2. Strike reach at contact frame within 0.80–1.05 m (+Z forward)',
    '  3. Pose-to-pose chain continuity error < 2.0 cm (Link N cancel -> Link N+1 Frame 0)',
    '  4. Clean return to neutral STANCE at final frame (< 2.0 cm)',
    '  5. Zero quaternion sign flips across all 52 bones + active non-zero finger curl',
    '--------------------------------------------------------------------------------',
    '',
  ];

  for (const r of results) {
    const status = r.passed ? '[PASS]' : '[WARN]';
    const reachStr = r.contactReachM > 0 ? `${r.contactReachM.toFixed(3)}m` : 'LOOP  ';
    lines.push(
      `${status} ${r.clipName.padEnd(36)} | Slide: ${r.maxPlantedFootSlideCm.toFixed(3)}cm | MinY: ${r.lowestFootHeightCm.toFixed(2)}cm | Reach: ${reachStr} | Chain: ${r.chainContinuityErrorCm.toFixed(2)}cm | Stance: ${r.stanceReturnErrorCm.toFixed(2)}cm | Flips: ${r.quaternionSignFlips}`,
    );
    if (r.notes.length > 0) {
      lines.push(`       Notes: ${r.notes.join(' ; ')}`);
    }
  }

  lines.push('', '================================================================================');
  return lines.join('\n');
}

function generateShonenReadme(
  tracks: CombatSolvedTrack[],
  packLabel: string,
  packSlug: string,
  tuning: CombatTuningOptions,
): string {
  return `================================================================================
COURTRIG — SHONEN COMBAT STUDIO (DBZ BUDOKAI MODE)
Unity 6 Animancer + Humanoid Export Pack: ${packLabel} (${tracks.length} clips)
================================================================================

WHAT IS INSIDE THIS ZIP
-----------------------
1. 01_Blender_Export_ShonenCombat_FBX.py
   - Builds the exact 52-bone Mixamo Humanoid armature (22 body + ALL 30 finger bones,
     1.75m stature, hip height 0.95m, feet flush at Z=0, rooted directly at mixamorig:Hips
     with NO Ball bone and NO moving floor Root bone).
   - Built directly in a TRUE Palms-Down Mixamo T-Pose rest pose (+Z Up, -Y Forward, +X Left).
   - Bakes real Frame 0..N inclusive at 60 FPS (NO dummy Frame 0 T-Pose hack!).
   - Exports ONE armature-only .fbx per clip into ./fbx/<ClipName>.fbx using exact Unity
     Humanoid settings + saves ShonenCombat_Studio_${packSlug}.blend with all actions.
2. timing/<ClipName>.json
   - Exact per-clip data-driven hit/cancel/recover timing sidecars (ZERO AnimationEvents!).
   - Includes Unity Left-Handed target-relative Shunpo/Instant Transmission warp choreography
     and target sky-launch / air-juggle / meteor-spike triggers (JsonUtility ready!).
3. Assets/Animations/HandToHand/ShonenStudio/Editor/ShonenCombatUnityImporter.cs
   - Folder-scoped Unity 6 AssetPostprocessor (acts ONLY on Assets/Animations/HandToHand/ShonenStudio/).
   - Sets Humanoid Avatar, hasTranslationDoF = true, Optimal compression (0.25f), Root Lock ON,
     Loop OFF on attacks (ON only for Idle/Guard/Block/Loop), and ZERO AnimationEvents.
4. Assets/Animations/HandToHand/ShonenStudio/Runtime/ShonenWarpChoreographyDriver.cs
   - Zero-dependency Unity 6 MonoBehaviour that reads timing/<ClipName>.json and executes
     front/behind/flank teleports, sky launches, mid-air juggles, meteor floor spikes, and
     Katana RightHand socket mounting automatically!
5. CombatIntegration_Snippet.txt
   - Ready-to-paste C# MeleeStyle arrays + CombatHeavyTiming ClipTiming.AtContact(...) table.
6. SHONEN_COMBAT_QA_REPORT.txt
   - Automated 5-point Physics, Reach, Foot-Slide, Chain Continuity & Quaternion QA audit.

QUICKSTART (3 STEPS TO UNITY 6 ANIMANCER)
-----------------------------------------
Step 1: Unzip this archive into a working folder.
Step 2: Run the Blender auto-exporter (Blender 3.6–4.x):
          blender --background --python 01_Blender_Export_ShonenCombat_FBX.py
        (Or open 01_Blender_Export_ShonenCombat_FBX.py in Blender Scripting tab -> Run Script).
        This generates ./fbx/<ClipName>.fbx (one Humanoid FBX per clip) and a studio .blend file.
Step 3: Copy into your Unity 6 project:
        - Assets/Animations/HandToHand/ShonenStudio/Editor/ShonenCombatUnityImporter.cs FIRST,
        - Assets/Animations/HandToHand/ShonenStudio/Runtime/ShonenWarpChoreographyDriver.cs,
        - drop ./fbx/*.fbx into Assets/Animations/HandToHand/ShonenStudio/,
        - drop ./timing/*.json into Assets/Animations/HandToHand/ShonenStudio/Timing/
          and pass each clip's TextAsset to warpDriver.BeginClip(timingJson, enemyTarget)!

TUNING USED FOR THIS EXPORT
---------------------------
Stance: ${tuning.mirror ? 'Southpaw (Mirrored)' : 'Orthodox'}
Attack Speed Multiplier: ${tuning.attackSpeed.toFixed(2)}x
Impact Hit-Stop Hold: ${tuning.impactHoldFrames} frames @ 60 FPS
Anticipation Coil Depth: ${tuning.anticipationCoil.toFixed(2)}x
`;
}

/**
 * Packages the complete Blender Auto-Export -> Per-Clip Humanoid FBX + Timing JSON + Unity Warp Driver Pack (.zip)
 * for any subset of clips (active combo, single clip, category, custom combo, or full library).
 */
export function buildShonenCombatZip(
  clipsToExport: CombatClipSpec[],
  allClips: CombatClipSpec[],
  tuning: CombatTuningOptions,
  packLabel: string,
  packSlug: string,
  continuityMode: ComboContinuityMode = 'adaptive',
): Blob {
  // Deduplicate by clip.id while preserving requested order
  const uniqueClips: CombatClipSpec[] = [];
  const seen = new Set<string>();
  for (const c of clipsToExport) {
    if (!seen.has(c.id)) {
      seen.add(c.id);
      uniqueClips.push(c);
    }
  }

  const tracks = uniqueClips.map((c) => solveCombatClipTrack(c, allClips, tuning));
  // Compute shared adaptive choreography plan when exporting a combo sequence (2-8 moves)
  const continuityPlan =
    tracks.length > 1 && tracks.length <= 8
      ? computeComboContinuityPlan(tracks, continuityMode)
      : null;
  const entries: ZipEntryInput[] = [];

  // 1. Primary Blender Auto-Export Python script (generates per-clip .fbx + .blend)
  entries.push({
    path: '01_Blender_Export_ShonenCombat_FBX.py',
    data: generateShonenBlenderScript(tracks, tuning, packSlug),
  });

  // 2. Per-clip Timing + Unity Warp Choreography JSON sidecars (timing/<ClipName>.json)
  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i];
    const tp = continuityPlan?.tracks[i];
    const sidecar = buildTimingSidecar(track, tuning, {
      choreographyOverride: tp?.effectiveChoreography,
      continuityMode: continuityPlan ? continuityMode : undefined,
      adaptiveOverride: Boolean(tp?.isAdaptiveAirMelee || tp?.isAdaptiveRangedAirTrack),
    });
    entries.push({
      path: `timing/${track.clip.clipName}.json`,
      data: `${JSON.stringify(sidecar, null, 2)}\n`,
    });
  }

  // 3. Folder-scoped Unity 6 Humanoid Auto-Importer
  entries.push({
    path: 'Assets/Animations/HandToHand/ShonenStudio/Editor/ShonenCombatUnityImporter.cs',
    data: generateShonenUnityImporterCs(),
  });

  // 4. Unity 6 Runtime Shunpo / Instant Transmission & Sky-Launch Choreography Driver
  entries.push({
    path: 'Assets/Animations/HandToHand/ShonenStudio/Runtime/ShonenWarpChoreographyDriver.cs',
    data: generateShonenWarpDriverCs(),
  });

  // 5. Unity C# MeleeStyle + CombatHeavyTiming integration snippet
  entries.push({
    path: 'CombatIntegration_Snippet.txt',
    data: generateCombatIntegrationSnippet(tracks, tuning),
  });

  // 6. 5-Point Physics & Chain Continuity QA Report
  entries.push({
    path: 'SHONEN_COMBAT_QA_REPORT.txt',
    data: generateShonenQAReport(uniqueClips, allClips, tuning),
  });

  // 7. Quickstart README
  entries.push({
    path: 'README_SHONEN_UNITY6_ANIMANCER.txt',
    data: generateShonenReadme(tracks, packLabel, packSlug, tuning),
  });

  return buildZipArchive(entries);
}

/**
 * Packages pre-solved Pose Library tracks (bespoke stances or captured action freeze-frames)
 * into a ready-to-import Blender Auto-Export -> Unity 6 Humanoid FBX Pack (.zip).
 */
export function buildShonenPoseZip(
  tracks: CombatSolvedTrack[],
  tuning: CombatTuningOptions,
  packLabel: string,
  packSlug: string,
): Blob {
  const entries: ZipEntryInput[] = [];
  entries.push({
    path: '01_Blender_Export_ShonenCombat_FBX.py',
    data: generateShonenBlenderScript(tracks, tuning, packSlug),
  });
  for (const track of tracks) {
    const sidecar = buildTimingSidecar(track, tuning);
    entries.push({
      path: `timing/${track.clip.clipName}.json`,
      data: `${JSON.stringify(sidecar, null, 2)}\n`,
    });
  }
  entries.push({
    path: 'Assets/Animations/HandToHand/ShonenStudio/Editor/ShonenCombatUnityImporter.cs',
    data: generateShonenUnityImporterCs(),
  });
  entries.push({
    path: 'README_SHONEN_UNITY6_ANIMANCER.txt',
    data: generateShonenReadme(tracks, packLabel, packSlug, tuning),
  });
  return buildZipArchive(entries);
}

