import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { evaluateClipPose } from './clips';
import {
  AnimationClipSpec,
  BONE_DEFS,
  BONE_MAP,
  BoneName,
  TuningOptions,
} from './rigSpec';
import { buildZipArchive, ZipEntryInput } from './zipBuilder';

const RAD2DEG = 180 / Math.PI;

// Pre-allocated math helpers
const _eulerXYZ = new THREE.Euler(0, 0, 0, 'XYZ');
const _eulerZXY = new THREE.Euler(0, 0, 0, 'ZXY');
const _quat = new THREE.Quaternion();
const _qY2Z = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
const _qY2ZInv = _qY2Z.clone().invert();
const _qBlender = new THREE.Quaternion();

/**
 * Converts a Three.js Y-up local rotation (XYZ radians) into Blender Z-up world-axis quaternion.
 * Mapping: Three (x, y, z) -> Blender (x, -z, y) via Rx(+90°).
 */
function threeEulerToBlenderQuat(rotRad: [number, number, number]): [number, number, number, number] {
  _eulerXYZ.set(rotRad[0], rotRad[1], rotRad[2], 'XYZ');
  _quat.setFromEuler(_eulerXYZ);
  _qBlender.copy(_qY2Z).multiply(_quat).multiply(_qY2ZInv).normalize();
  return [_qBlender.w, _qBlender.x, _qBlender.y, _qBlender.z];
}

function fmt(n: number): string {
  const v = Math.abs(n) < 1e-5 ? 0 : n;
  return v.toFixed(4);
}

/**
 * Builds a complete, self-contained Blender 3.6 / 4.x Python (.py) script that constructs
 * the 22-bone Mixamo/Rigify-compatible NBA Defender Armature in Blender Z-up space,
 * bakes one or all 10 defensive animations as named Actions with Game-Engine Pose Markers,
 * and pushes every Action onto NLA tracks for one-click FBX / UE5 / Unity export.
 */
export function generateBlenderPythonScript(
  clips: AnimationClipSpec[],
  tuning: TuningOptions,
): string {
  const fps = tuning.exportFps;
  const suffix = `${tuning.mirror ? '_Mirrored' : ''}${
    tuning.rootMotion ? '_RootMotion' : '_InPlace'
  }`;

  const restWorldThree: Record<string, [number, number, number]> = {};
  for (const b of BONE_DEFS) {
    if (!b.parent) {
      restWorldThree[b.name] = [...b.offset];
    } else {
      const p = restWorldThree[b.parent];
      restWorldThree[b.name] = [
        p[0] + b.offset[0],
        p[1] + b.offset[1],
        p[2] + b.offset[2],
      ];
    }
  }

  const childMap: Record<string, BoneName[]> = {};
  for (const b of BONE_DEFS) {
    if (b.parent) {
      if (!childMap[b.parent]) childMap[b.parent] = [];
      childMap[b.parent].push(b.name);
    }
  }

  const boneSpecLines: string[] = [];
  for (const b of BONE_DEFS) {
    const headT = restWorldThree[b.name];
    let tailT: [number, number, number];
    const children = childMap[b.name] ?? [];
    if (b.name === 'Hips') {
      tailT = restWorldThree['Spine'];
    } else if (b.name === 'Spine2') {
      tailT = restWorldThree['Neck'];
    } else if (children.length === 1) {
      tailT = restWorldThree[children[0]];
    } else if (b.tipOffset) {
      tailT = [
        headT[0] + b.tipOffset[0],
        headT[1] + b.tipOffset[1],
        headT[2] + b.tipOffset[2],
      ];
    } else {
      tailT = [headT[0], headT[1] + 0.12, headT[2]];
    }

    const hB = `(${fmt(headT[0])}, ${fmt(-headT[2])}, ${fmt(headT[1])})`;
    const tB = `(${fmt(tailT[0])}, ${fmt(-tailT[2])}, ${fmt(tailT[1])})`;
    const parentStr = b.parent ? `"${b.parent}"` : 'None';
    boneSpecLines.push(`    ("${b.name}", ${parentStr}, ${hB}, ${tB}),`);
  }

  const actionBlocks: string[] = [];
  const restHipsThree = restWorldThree['Hips'];

  for (const clip of clips) {
    const totalFrames = Math.max(12, Math.round(clip.durationSec * fps));
    const actionName = `${clip.blenderName}${suffix}`;
    const frameEntries: string[] = [];

    for (let f = 0; f <= totalFrames; f++) {
      const t = f / totalFrames;
      const pose = evaluateClipPose(clip, t, tuning);

      const dxT = pose.rootPos[0] - restHipsThree[0];
      const dyT = pose.rootPos[1] - restHipsThree[1];
      const dzT = pose.rootPos[2] - restHipsThree[2];
      const locB = `(${fmt(dxT)}, ${fmt(-dzT)}, ${fmt(dyT)})`;

      const boneQuats: string[] = [];
      for (const b of BONE_DEFS) {
        const q = threeEulerToBlenderQuat(pose.rotations[b.name]);
        boneQuats.push(`"${b.name}": (${fmt(q[0])}, ${fmt(q[1])}, ${fmt(q[2])}, ${fmt(q[3])})`);
      }
      frameEntries.push(`        (${f + 1}, ${locB}, {${boneQuats.join(', ')}}),`);
    }

    const contactStartF = Math.round(clip.contactWindow[0] * totalFrames) + 1;
    const peakF = Math.round(clip.peakTime * totalFrames) + 1;
    const contactEndF = Math.round(clip.contactWindow[1] * totalFrames) + 1;

    const mirrorMarkerName = (name: string): string => {
      if (!tuning.mirror) return name;
      if (name.endsWith('_L')) return name.slice(0, -2) + '_R';
      if (name.endsWith('_R')) return name.slice(0, -2) + '_L';
      return name;
    };

    const markersBlock =
      (clip.category === 'layup' || clip.category === 'dunk' || clip.category === 'dribble') &&
      clip.footwork &&
      clip.footwork.length > 0
        ? `[
${clip.footwork
  .map((fw) => {
    const fNum = Math.max(1, Math.min(totalFrames + 1, Math.round(fw.t * totalFrames) + 1));
    return `            ("${mirrorMarkerName(fw.markerName)}", ${fNum}),`;
  })
  .join('\n')}
        ]`
        : `[
            ("ANTICIPATION", 1),
            ("CONTACT_START", ${contactStartF}),
            ("PEAK_IMPACT", ${peakF}),
            ("CONTACT_END", ${contactEndF}),
            ("RECOVERY_END", ${totalFrames + 1}),
        ]`;

    actionBlocks.push(`    {
        "name": "${actionName}",
        "total_frames": ${totalFrames + 1},
        "markers": ${markersBlock},
        "frames": [
${frameEntries.join('\n')}
        ],
    },`);
  }

  return `# =============================================================================
# CourtRig — AAA NBA Animation Pack for Blender (3.6 / 4.x)
# Clips Included (${clips.length}): ${clips.map((c) => c.title).join(', ')}
# Rig Standard: 22-Bone Mixamo / Rigify / UE5 Retarget-Ready Armature
# Settings: ${fps} FPS | ${tuning.rootMotion ? 'Full Root Motion' : 'In-Place (Game-Engine Driven)'} | ${tuning.mirror ? 'Mirrored (Left/Right Swapped)' : 'Standard Handedness'} | Explosiveness ${Math.round(tuning.explosiveness * 100)}%
#
# HOW TO USE IN BLENDER:
#   1. Open Blender -> Scripting Workspace -> Click "Open" and load this .py file.
#   2. Click "Run Script" (Alt + P).
#   3. Press Spacebar in the 3D Viewport to play. Every clip is saved as an Action
#      and staged on NLA tracks so File -> Export -> FBX / glTF exports all clips!
# =============================================================================

import bpy
from mathutils import Vector, Quaternion

FPS = ${fps}
ARMATURE_NAME = "NBA_Defender_Rig"

BONE_SPECS = [
${boneSpecLines.join('\n')}
]

CLIPS_DATA = [
${actionBlocks.join('\n')}
]


def build_armature():
    if ARMATURE_NAME in bpy.data.objects:
        old_obj = bpy.data.objects[ARMATURE_NAME]
        bpy.data.objects.remove(old_obj, do_unlink=True)

    arm_data = bpy.data.armatures.new(ARMATURE_NAME + "_Data")
    arm_data.display_type = 'OCTAHEDRAL'
    arm_data.show_names = False
    arm_obj = bpy.data.objects.new(ARMATURE_NAME, arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    arm_obj.select_set(True)

    bpy.ops.object.mode_set(mode='EDIT')
    edit_bones = arm_data.edit_bones
    created = {}

    for name, parent_name, head, tail in BONE_SPECS:
        eb = edit_bones.new(name)
        eb.head = Vector(head)
        tail_vec = Vector(tail)
        if (tail_vec - eb.head).length < 0.01:
            tail_vec = eb.head + Vector((0.0, 0.0, 0.1))
        eb.tail = tail_vec
        eb.roll = 0.0
        created[name] = eb

    for name, parent_name, _, _ in BONE_SPECS:
        if parent_name and parent_name in created:
            created[name].parent = created[parent_name]
            eb = created[name]
            pb = created[parent_name]
            eb.use_connect = (eb.head - pb.tail).length < 0.005

    rest_quats = {}
    for name, eb in created.items():
        rest_quats[name] = eb.matrix.to_3x3().to_quaternion().normalized()

    bpy.ops.object.mode_set(mode='POSE')
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = 'QUATERNION'

    return arm_obj, rest_quats


def bake_actions(arm_obj, rest_quats):
    scene = bpy.context.scene
    scene.render.fps = FPS
    if not arm_obj.animation_data:
        arm_obj.animation_data_create()

    first_action = None
    first_end = 60

    for clip in CLIPS_DATA:
        action = bpy.data.actions.new(name=clip["name"])
        action.use_fake_user = True
        arm_obj.animation_data.action = action

        if first_action is None:
            first_action = action
            first_end = clip["total_frames"]

        for marker_name, marker_frame in clip["markers"]:
            pm = action.pose_markers.new(marker_name)
            pm.frame = marker_frame

        hips_rest_inv = rest_quats["Hips"].inverted()

        for frame_num, hips_delta_world, bone_quats in clip["frames"]:
            hips_pb = arm_obj.pose.bones["Hips"]
            hips_pb.location = hips_rest_inv @ Vector(hips_delta_world)
            hips_pb.keyframe_insert(data_path="location", frame=frame_num)

            for bname, q_world_tuple in bone_quats.items():
                pb = arm_obj.pose.bones[bname]
                rq = rest_quats[bname]
                q_delta_world = Quaternion(q_world_tuple)
                q_basis = rq.inverted() @ q_delta_world @ rq
                pb.rotation_quaternion = q_basis.normalized()
                pb.keyframe_insert(data_path="rotation_quaternion", frame=frame_num)

        if hasattr(action, "fcurves"):
            for fcu in action.fcurves:
                for kp in fcu.keyframe_points:
                    kp.interpolation = 'BEZIER'
                    kp.handle_left_type = 'AUTO_CLAMPED'
                    kp.handle_right_type = 'AUTO_CLAMPED'

        # Push onto muted NLA track so FBX / glTF batch exporters detect every clip
        track = arm_obj.animation_data.nla_tracks.new()
        track.name = clip["name"]
        track.mute = True
        track.strips.new(clip["name"], 1, action)

    if first_action is not None:
        arm_obj.animation_data.action = first_action
        scene.frame_start = 1
        scene.frame_end = first_end
        scene.frame_set(1)


def main():
    arm_obj, rest_quats = build_armature()
    bake_actions(arm_obj, rest_quats)
    bpy.ops.object.mode_set(mode='OBJECT')
    print(f"[CourtRig] Built '{ARMATURE_NAME}' with {len(CLIPS_DATA)} AAA NBA action(s) at {FPS} FPS.")


if __name__ == "__main__":
    main()
`;
}

/**
 * Generates a standards-compliant Biovision Hierarchy (.bvh) motion capture file
 * in centimeters (Y-up) for native import into Blender, Unreal Engine 5, Unity, and Maya.
 */
export function generateBVH(
  clip: AnimationClipSpec,
  tuning: TuningOptions,
  originZero = false,
): string {
  const fps = tuning.exportFps;
  const totalFrames = Math.max(12, Math.round(clip.durationSec * fps));
  const frameTime = 1 / fps;
  const startPose = originZero && tuning.rootMotion ? evaluateClipPose(clip, 0, tuning) : null;

  const childrenMap: Record<string, BoneName[]> = {};
  for (const b of BONE_DEFS) {
    if (b.parent) {
      if (!childrenMap[b.parent]) childrenMap[b.parent] = [];
      childrenMap[b.parent].push(b.name);
    }
  }

  const boneOrder: BoneName[] = [];
  const lines: string[] = ['HIERARCHY'];

  function writeJoint(name: BoneName, depth: number) {
    boneOrder.push(name);
    const indent = '  '.repeat(depth);
    const def = BONE_MAP[name];
    const isRoot = def.parent === null;

    lines.push(`${indent}${isRoot ? 'ROOT' : 'JOINT'} ${name}`);
    lines.push(`${indent}{`);

    const ox = def.offset[0] * 100;
    const oy = def.offset[1] * 100;
    const oz = def.offset[2] * 100;
    lines.push(`${indent}  OFFSET ${ox.toFixed(4)} ${oy.toFixed(4)} ${oz.toFixed(4)}`);

    if (isRoot) {
      lines.push(
        `${indent}  CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation`,
      );
    } else {
      lines.push(`${indent}  CHANNELS 3 Zrotation Xrotation Yrotation`);
    }

    const kids = childrenMap[name] ?? [];
    if (kids.length === 0) {
      const tip = def.tipOffset ?? [0, -0.15, 0];
      lines.push(`${indent}  End Site`);
      lines.push(`${indent}  {`);
      lines.push(
        `${indent}    OFFSET ${(tip[0] * 100).toFixed(4)} ${(tip[1] * 100).toFixed(4)} ${(tip[2] * 100).toFixed(4)}`,
      );
      lines.push(`${indent}  }`);
    } else {
      for (const kid of kids) {
        writeJoint(kid, depth + 1);
      }
    }
    lines.push(`${indent}}`);
  }

  writeJoint('Hips', 0);

  lines.push('MOTION');
  lines.push(`Frames: ${totalFrames + 1}`);
  lines.push(`Frame Time: ${frameTime.toFixed(6)}`);

  for (let f = 0; f <= totalFrames; f++) {
    const t = f / totalFrames;
    const pose = evaluateClipPose(clip, t, tuning);
    const vals: string[] = [];

    const rx = startPose ? pose.rootPos[0] - startPose.rootPos[0] : pose.rootPos[0];
    const ry = pose.rootPos[1];
    const rz = startPose ? pose.rootPos[2] - startPose.rootPos[2] : pose.rootPos[2];
    vals.push(
      (rx * 100).toFixed(4),
      (ry * 100).toFixed(4),
      (rz * 100).toFixed(4),
    );

    for (const bName of boneOrder) {
      const rot = pose.rotations[bName];
      _eulerXYZ.set(rot[0], rot[1], rot[2], 'XYZ');
      _quat.setFromEuler(_eulerXYZ);
      _eulerZXY.setFromQuaternion(_quat, 'ZXY');
      vals.push(
        (_eulerZXY.z * RAD2DEG).toFixed(3),
        (_eulerZXY.x * RAD2DEG).toFixed(3),
        (_eulerZXY.y * RAD2DEG).toFixed(3),
      );
    }
    lines.push(vals.join(' '));
  }

  return lines.join('\n') + '\n';
}

function buildThreeClip(
  clip: AnimationClipSpec,
  tuning: TuningOptions,
  originZero = false,
): THREE.AnimationClip {
  const fps = tuning.exportFps;
  const totalFrames = Math.max(12, Math.round(clip.durationSec * fps));
  const times: number[] = [];
  const rootPosValues: number[] = [];
  const boneQuatBuffers: Record<BoneName, number[]> = {} as Record<BoneName, number[]>;
  const startPose = originZero && tuning.rootMotion ? evaluateClipPose(clip, 0, tuning) : null;

  for (const b of BONE_DEFS) {
    boneQuatBuffers[b.name] = [];
  }

  for (let f = 0; f <= totalFrames; f++) {
    const t = f / totalFrames;
    times.push(t * clip.durationSec);
    const pose = evaluateClipPose(clip, t, tuning);
    const rx = startPose ? pose.rootPos[0] - startPose.rootPos[0] : pose.rootPos[0];
    const ry = pose.rootPos[1];
    const rz = startPose ? pose.rootPos[2] - startPose.rootPos[2] : pose.rootPos[2];
    rootPosValues.push(rx, ry, rz);

    for (const b of BONE_DEFS) {
      const rot = pose.rotations[b.name];
      _eulerXYZ.set(rot[0], rot[1], rot[2], 'XYZ');
      _quat.setFromEuler(_eulerXYZ);
      boneQuatBuffers[b.name].push(_quat.x, _quat.y, _quat.z, _quat.w);
    }
  }

  const tracks: THREE.KeyframeTrack[] = [
    new THREE.VectorKeyframeTrack('Hips.position', times, rootPosValues),
  ];

  for (const b of BONE_DEFS) {
    tracks.push(
      new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, boneQuatBuffers[b.name]),
    );
  }

  const clipName = `${clip.blenderName}${tuning.mirror ? '_Mirrored' : ''}${
    tuning.rootMotion ? '_RootMotion' : '_InPlace'
  }`;
  return new THREE.AnimationClip(clipName, clip.durationSec, tracks);
}

/**
 * Exports the articulated 22-bone defender rig with one or multiple baked AnimationClips
 * into a binary .glb file via GLTFExporter.
 */
export async function exportClipsToGLB(
  defenderRoot: THREE.Object3D,
  clips: AnimationClipSpec[],
  tuning: TuningOptions,
  originZero = false,
): Promise<ArrayBuffer> {
  const animClips = clips.map((c) => buildThreeClip(c, tuning, originZero));
  const exporter = new GLTFExporter();
  return new Promise<ArrayBuffer>((resolve, reject) => {
    exporter.parse(
      defenderRoot,
      (result) => {
        if (result instanceof ArrayBuffer) {
          resolve(result);
        } else {
          const json = JSON.stringify(result);
          resolve(new TextEncoder().encode(json).buffer);
        }
      },
      (err) => reject(err),
      {
        binary: true,
        animations: animClips,
        onlyVisible: true,
      },
    );
  });
}

export async function exportRigToGLB(
  defenderRoot: THREE.Object3D,
  clip: AnimationClipSpec,
  tuning: TuningOptions,
): Promise<ArrayBuffer> {
  return exportClipsToGLB(defenderRoot, [clip], tuning);
}

/**
 * Builds the complete all-in-one ZIP archive containing:
 * - 00_MASTER_ALL_10_CLIPS_BLENDER.py (all clips + armature + NLA tracks)
 * - blender_scripts/*.py (individual scripts for every clip)
 * - bvh_mocap/*.bvh (all 10 motion capture files)
 * - glb_game_assets/NBA_Defender_All_10_Clips.glb (multi-clip 3D game asset)
 * - README_BLENDER_GAME_IMPORT.txt (contact frame table & engine guide)
 */
export async function buildDownloadAllZip(
  clips: AnimationClipSpec[],
  tuning: TuningOptions,
  exportAllGLBFn: () => Promise<ArrayBuffer>,
  packSlug?: string,
): Promise<Blob> {
  const fps = tuning.exportFps;
  const tag = `${tuning.mirror ? 'Mirrored_' : ''}${
    tuning.rootMotion ? 'RootMotion' : 'InPlace'
  }_${fps}fps`;
  const scopePrefix =
    packSlug && packSlug !== 'AllClips'
      ? `${packSlug}_${clips.length}Clips`
      : `ALL_${clips.length}_CLIPS`;
  const masterScriptName = `00_MASTER_${scopePrefix}_BLENDER_${tag}.py`;
  const multiGlbName = `glb_game_assets/CourtRig_${scopePrefix}_${tag}.glb`;

  const entries: ZipEntryInput[] = [];

  // 1. Master Blender Python Script with all included clips + NLA tracks
  entries.push({
    path: masterScriptName,
    data: generateBlenderPythonScript(clips, tuning),
  });

  // 2. Individual Blender Python Scripts + BVH Mocap files for every clip
  const tableRows: string[] = [];
  for (const clip of clips) {
    const totalFrames = Math.max(12, Math.round(clip.durationSec * fps));
    const cStart = Math.round(clip.contactWindow[0] * totalFrames) + 1;
    const cPeak = Math.round(clip.peakTime * totalFrames) + 1;
    const cEnd = Math.round(clip.contactWindow[1] * totalFrames) + 1;

    entries.push({
      path: `blender_scripts/${clip.blenderName}_${tag}.py`,
      data: generateBlenderPythonScript([clip], tuning),
    });
    entries.push({
      path: `bvh_mocap/${clip.blenderName}_${tag}.bvh`,
      data: generateBVH(clip, tuning),
    });

    const detailLabel =
      (clip.category === 'layup' || clip.category === 'dunk' || clip.category === 'dribble') &&
      clip.legalStepSummary
        ? `${
            clip.category === 'dunk'
              ? 'Slam'
              : clip.category === 'dribble'
              ? 'Peak'
              : 'Release'
          }: f${cPeak} | ${clip.legalStepSummary}`
        : `Contact: f${cStart}-f${cEnd} (Peak f${cPeak})`;

    tableRows.push(
      `  - ${clip.blenderName.padEnd(32)} | ${clip.category.toUpperCase().padEnd(8)} | ${(totalFrames + 1)
        .toString()
        .padStart(3)}f (${clip.durationSec.toFixed(2)}s) | ${detailLabel}`,
    );
  }

  // 3. Single Multi-Clip Rigged GLB containing all included clips
  const allGlbBuffer = await exportAllGLBFn();
  entries.push({
    path: multiGlbName,
    data: allGlbBuffer,
  });

  // 4. Production Game Engine & Blender Import README
  const readme = `===============================================================================
COURTRIG — NBA ANIMATION PACK (${packSlug && packSlug !== 'AllClips' ? `${packSlug} — ` : ''}${clips.length} CLIPS)
===============================================================================
Export Settings:
  Frame Rate:    ${fps} FPS
  Translation:   ${tuning.rootMotion ? 'Full Root Motion' : 'In-Place (Code-Driven Movement)'}
  Handedness:    ${tuning.mirror ? 'Mirrored (Left/Right Swapped)' : 'Standard'}
  Explosiveness: ${Math.round(tuning.explosiveness * 100)}%
  Rig Standard:  22-Bone Mixamo / Rigify / UE5 Retarget-Ready Hierarchy

INCLUDED FILES:
  1. ${masterScriptName}
     -> Run once in Blender 3.6/4.x Scripting tab to generate the complete
        rig with all ${clips.length} Actions, Pose Markers, and NLA tracks.
  2. blender_scripts/ (${clips.length} individual .py files)
     -> Load any clip individually in Blender.
  3. bvh_mocap/ (${clips.length} .bvh motion capture files)
     -> Standard cm-scale ZXY Euler mocap for Blender, UE5 IK Retargeter,
        Unity Humanoid, Maya, and MotionBuilder.
  4. ${multiGlbName}
     -> Single binary glTF 2.0 containing the articulated 3D rig and all
        ${clips.length} embedded animation clips ready for Blender, Godot, Unity, and UE5.

CLIP & GAME-ENGINE EVENT FRAME TABLE (${fps} FPS):
${tableRows.join('\n')}

BLENDER QUICK START:
  1. Open Blender -> Scripting -> Open -> ${masterScriptName}
  2. Press Alt + P (Run Script).
  3. Switch between all ${clips.length} clips in the Dope Sheet -> Action Editor.
  4. Export to Unreal Engine 5 / Unity via File -> Export -> FBX (.fbx) with
     "Bake Animation" and "NLA Strips" enabled.
`;
  entries.push({
    path: 'README_BLENDER_GAME_IMPORT.txt',
    data: readme,
  });

  return buildZipArchive(entries);
}

export function triggerFileDownload(
  content: string | ArrayBuffer | Blob,
  filename: string,
  mimeType: string,
) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
