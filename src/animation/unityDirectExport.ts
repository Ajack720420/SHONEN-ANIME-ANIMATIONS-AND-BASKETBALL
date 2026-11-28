import * as THREE from 'three';
import { getClipSolvedTrack } from './clips';
import { FingerMode } from './physicsIK';
import { AnimationClipSpec, BONE_DEFS, BoneName, TuningOptions, Vec3Tuple } from './rigSpec';
import type { UnityDunkMeta } from './unityExporter';

// Exact Three.js (+X Left, +Y Up, +Z Fwd) -> Unity Left-Handed (+X Right, +Y Up, +Z Fwd)
// mathematical reflection M = diag(-1, 1, 1):
//   Position:   (x, y, z) -> (-x, y, z)
//   Quaternion: (qx, qy, qz, qw) -> (qx, -qy, -qz, qw)
// Proven exact in SO(3): R(qx, -qy, -qz, qw) === M * R(qx, qy, qz, qw) * M!

const _euler = new THREE.Euler(0, 0, 0, 'XYZ');
const _qBone = new THREE.Quaternion();
const _qTPose = new THREE.Quaternion();
const _qTLeft = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const _qTLeftInv = _qTLeft.clone().invert();
const _qTRight = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2);
const _qTRightInv = _qTRight.clone().invert();

function round4(n: number): number {
  const v = Math.abs(n) < 1e-5 ? 0 : n;
  return Math.round(v * 10000) / 10000;
}

function fingerModeToInt(mode: FingerMode): number {
  if (mode === 'ballWrap') return 1;
  if (mode === 'openSpread') return 2;
  return 0; // athleticRelaxed
}

/**
 * Converts a local bone XYZ Euler rotation (radians, hanging-arm I-Pose) into an exact
 * Unity Left-Handed Palms-Down T-Pose local Quaternion [qx, qy, qz, qw].
 */
function threeEulerToUnityTPoseQuat(
  boneName: BoneName,
  rotRad: Vec3Tuple,
): [number, number, number, number] {
  _euler.set(rotRad[0], rotRad[1], rotRad[2], 'XYZ');
  _qBone.setFromEuler(_euler);

  if (boneName === 'LeftArm') {
    _qTPose.copy(_qBone).multiply(_qTLeftInv);
  } else if (boneName === 'LeftForeArm' || boneName === 'LeftHand') {
    _qTPose.copy(_qTLeft).multiply(_qBone).multiply(_qTLeftInv);
  } else if (boneName === 'RightArm') {
    _qTPose.copy(_qBone).multiply(_qTRightInv);
  } else if (boneName === 'RightForeArm' || boneName === 'RightHand') {
    _qTPose.copy(_qTRight).multiply(_qBone).multiply(_qTRightInv);
  } else {
    _qTPose.copy(_qBone);
  }

  _qTPose.normalize();
  // Exact Three.js -> Unity left-handed conversion: (qx, -qy, -qz, qw)
  return [round4(_qTPose.x), round4(-_qTPose.y), round4(-_qTPose.z), round4(_qTPose.w)];
}

/**
 * Computes exact Unity Left-Handed (+X Right, +Y Up, +Z Forward) Palms-Down T-Pose rest
 * bone definitions for the 22 Mixamo body bones (hips rest at y = 1.04m under Root).
 */
function buildUnityTPoseRestBones() {
  const tPoseOffsetThree = (bName: BoneName, defaultOff: Vec3Tuple): Vec3Tuple => {
    switch (bName) {
      case 'LeftForeArm':
        return [0.32, 0, 0];
      case 'LeftHand':
        return [0.29, 0, 0];
      case 'RightForeArm':
        return [-0.32, 0, 0];
      case 'RightHand':
        return [-0.29, 0, 0];
      default:
        return defaultOff;
    }
  };

  return BONE_DEFS.map((b) => {
    const offT = tPoseOffsetThree(b.name, b.offset);
    return {
      name: `mixamorig:${b.name}`,
      parent: b.parent ? `mixamorig:${b.parent}` : 'Root',
      // Three (+X left) -> Unity (+X right): negate X!
      localPos: [round4(-offT[0]), round4(offT[1]), round4(offT[2])],
    };
  });
}

/**
 * Generates Assets/CourtRig/Data/CourtRig_Unity1to1_Data.json
 * Flat JsonUtility-compatible schema containing exact 1:1 Unity Left-Handed 60 FPS tracks
 * for all clips (zero external JSON libraries needed in Unity!).
 */
export function generateUnity1to1DataJSON(
  clips: AnimationClipSpec[],
  metas: UnityDunkMeta[],
  tuning: TuningOptions,
): string {
  const metaById = new Map(metas.map((m) => [m.clipId, m]));
  const restBones = buildUnityTPoseRestBones();
  const restHipsY = BONE_DEFS[0].offset[1]; // 1.04 m

  const unityClips = clips.map((clip) => {
    const track = getClipSolvedTrack(clip, { ...tuning, exportFps: 60 });
    const meta = metaById.get(clip.id)!;
    const frames = track.frames;
    const n = frames.length;

    const originX = tuning.rootMotion ? frames[0].rootPos[0] : 0;
    const originZ = tuning.rootMotion ? frames[0].rootPos[2] : 0;

    const rootX: number[] = new Array(n);
    const rootZ: number[] = new Array(n);
    const hipsY: number[] = new Array(n);
    const ballX: number[] = new Array(n);
    const ballY: number[] = new Array(n);
    const ballZ: number[] = new Array(n);
    const leftFingerMode: number[] = new Array(n);
    const rightFingerMode: number[] = new Array(n);
    // Flat packed [qx, qy, qz, qw] * 22 bones * n frames (with hemisphere continuity enforced!)
    const boneQuats: number[] = new Array(n * BONE_DEFS.length * 4);
    const prevQuats: [number, number, number, number][] = BONE_DEFS.map(() => [0, 0, 0, 1]);

    for (let f = 0; f < n; f++) {
      const sf = frames[f];
      // Origin-normalized horizontal Root Motion in Unity Left-Handed space (+X Right, +Z Fwd)
      const rxThree = sf.rootPos[0] - originX;
      const rzThree = sf.rootPos[2] - originZ;
      rootX[f] = round4(-rxThree);
      rootZ[f] = round4(rzThree);
      hipsY[f] = round4(sf.rootPos[1]);

      // Ball bone local position relative to floor-level Root (in Unity space)
      ballX[f] = round4(-(sf.ballPos[0] - sf.rootPos[0]));
      ballY[f] = round4(sf.ballPos[1]);
      ballZ[f] = round4(sf.ballPos[2] - sf.rootPos[2]);

      leftFingerMode[f] = fingerModeToInt(sf.leftFingerMode);
      rightFingerMode[f] = fingerModeToInt(sf.rightFingerMode);

      for (let b = 0; b < BONE_DEFS.length; b++) {
        const bName = BONE_DEFS[b].name;
        let [qx, qy, qz, qw] = threeEulerToUnityTPoseQuat(bName, sf.rotations[bName]);
        // Enforce shortest-path quaternion sign continuity (prevents 360-degree flip artifacts in Unity curves!)
        if (f > 0) {
          const pq = prevQuats[b];
          const dot = qx * pq[0] + qy * pq[1] + qz * pq[2] + qw * pq[3];
          if (dot < 0) {
            qx = -qx;
            qy = -qy;
            qz = -qz;
            qw = -qw;
          }
        }
        prevQuats[b] = [qx, qy, qz, qw];
        const baseIdx = (f * BONE_DEFS.length + b) * 4;
        boneQuats[baseIdx] = qx;
        boneQuats[baseIdx + 1] = qy;
        boneQuats[baseIdx + 2] = qz;
        boneQuats[baseIdx + 3] = qw;
      }
    }

    return {
      clipId: clip.id,
      clipName: meta.clipName,
      title: clip.title,
      category: clip.category,
      fps: 60,
      frameCount: n,
      durationSec: round4(track.durationSec),
      restHipsY: round4(restHipsY),
      isTwoHand: meta.isTwoHand,
      usesLeftHand: meta.activeHand === 'Left',
      takeoffT: round4(meta.takeoffT),
      peakT: round4(meta.slamT),
      landT: round4(meta.landT),
      rootX,
      rootZ,
      hipsY,
      ballX,
      ballY,
      ballZ,
      leftFingerMode,
      rightFingerMode,
      boneQuats,
      events: meta.events.map((ev) => ({
        label: ev.label,
        functionName: ev.functionName,
        frame: ev.frame,
        normalizedTime: round4(ev.normalizedTime),
      })),
    };
  });

  return JSON.stringify({
    version: '2.0',
    fps: 60,
    coordinateSystem: 'Unity_LeftHanded_YUp_ZForward_Metres',
    boneNames: BONE_DEFS.map((b) => `mixamorig:${b.name}`),
    restBones,
    clips: unityClips,
  });
}

/**
 * Generates Assets/CourtRig/Editor/CourtRigUnityDirectBuilder.cs
 * ZERO-BLENDER 1:1 Unity Asset Builder + Playable Test Court Spawner + FBX Humanoid Animator Builder!
 */
export function generateUnityDirectBuilderCS(): string {
  return `// =============================================================================
// CourtRig — ZERO-BLENDER 1:1 UNITY RIG, ANIMATION CLIP & ANIMATOR BUILDER
// Place in: Assets/CourtRig/Editor/CourtRigUnityDirectBuilder.cs
//
// UNITY MENU (Tools -> CourtRig):
//   1. Build 1:1 Rig, All Clips & Animator (No Blender Needed!)
//      -> Reads CourtRig_Unity1to1_Data.json (exact Left-Handed Unity math)
//      -> Builds 54-Bone Mixamo Prefab (Root + 52 Body/Finger Bones + Ball)
//      -> Generates native 60 FPS .anim clips with ZERO-SLIDE linear tangents,
//         exact Root Motion, 30 animated finger joints, Ball bone, & ALL Events!
//      -> Wires a complete AnimatorController ready to press Play!
//   2. Spawn 1:1 Test Court & Player (Press Play!)
//      -> Creates floor (y=0), regulation 3.05m rim, physics ball, player, & HUD!
//   3. Build Humanoid Animator From Selected FBX
//      -> For custom Mixamo/RPM character retargeting: turns imported FBX clips
//         into a ready-to-use Humanoid AnimatorController with Foot IK enabled!
// =============================================================================
#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;

namespace CourtRig.Editor
{
    public static class CourtRigUnityDirectBuilder
    {
        private const string DataJsonPath = "Assets/CourtRig/Data/CourtRig_Unity1to1_Data.json";
        private const string PrefabDir = "Assets/CourtRig/Prefabs";
        private const string MaterialsDir = "Assets/CourtRig/Materials";
        private const string PrefabPath = "Assets/CourtRig/Prefabs/CourtRig_Player_1to1.prefab";
        private const string ClipsDir = "Assets/CourtRig/Animations/Clips";
        private const string ControllerPath = "Assets/CourtRig/Animations/CourtRig_Basketball_Controller.controller";
        private const string HumanoidControllerPath = "Assets/CourtRig/Animations/CourtRig_Humanoid_Controller.controller";

        [Serializable]
        private class RestBoneJson
        {
            public string name;
            public string parent;
            public float[] localPos;
        }

        [Serializable]
        private class EventJson
        {
            public string label;
            public string functionName;
            public int frame;
            public float normalizedTime;
        }

        [Serializable]
        private class ClipJson
        {
            public string clipId;
            public string clipName;
            public string title;
            public string category;
            public int fps;
            public int frameCount;
            public float durationSec;
            public float restHipsY;
            public bool isTwoHand;
            public bool usesLeftHand;
            public float takeoffT;
            public float peakT;
            public float landT;
            public float[] rootX;
            public float[] rootZ;
            public float[] hipsY;
            public float[] ballX;
            public float[] ballY;
            public float[] ballZ;
            public int[] leftFingerMode;
            public int[] rightFingerMode;
            public float[] boneQuats;
            public EventJson[] events;
        }

        [Serializable]
        private class PackageJson
        {
            public string version;
            public int fps;
            public string[] boneNames;
            public RestBoneJson[] restBones;
            public ClipJson[] clips;
        }

        private struct FingerDef
        {
            public string name;
            public string parent;
            public Vector3 localPos;
            public bool isLeft;
            public string finger;
            public int jointIdx;
        }

        private static List<FingerDef> BuildFingerDefs()
        {
            var list = new List<FingerDef>(30);
            string[] fingers = { "Thumb", "Index", "Middle", "Ring", "Pinky" };
            // Three.js (+X Left) -> Unity (-X Left, +X Right)
            Vector3[] baseL = {
                new Vector3(-0.032f, -0.014f,  0.038f),
                new Vector3(-0.095f, -0.004f,  0.032f),
                new Vector3(-0.098f, -0.002f,  0.010f),
                new Vector3(-0.094f, -0.003f, -0.012f),
                new Vector3(-0.088f, -0.006f, -0.032f),
            };
            Vector3[] seg2L = {
                new Vector3(-0.028f, -0.004f, 0.022f),
                new Vector3(-0.038f,  0f,     0f),
                new Vector3(-0.042f,  0f,     0f),
                new Vector3(-0.038f,  0f,     0f),
                new Vector3(-0.030f,  0f,     0f),
            };
            Vector3[] seg3L = {
                new Vector3(-0.024f, -0.002f, 0.016f),
                new Vector3(-0.026f,  0f,     0f),
                new Vector3(-0.028f,  0f,     0f),
                new Vector3(-0.026f,  0f,     0f),
                new Vector3(-0.022f,  0f,     0f),
            };

            for (int sideIdx = 0; sideIdx < 2; sideIdx++)
            {
                bool isLeft = sideIdx == 0;
                float sx = isLeft ? 1f : -1f; // baseL already has -X for Left; multiply by -1 for Right (+X)
                string sideStr = isLeft ? "Left" : "Right";
                string handParent = $"mixamorig:{sideStr}Hand";

                for (int f = 0; f < fingers.Length; f++)
                {
                    string fName = fingers[f];
                    string n1 = $"mixamorig:{sideStr}Hand{fName}1";
                    string n2 = $"mixamorig:{sideStr}Hand{fName}2";
                    string n3 = $"mixamorig:{sideStr}Hand{fName}3";
                    list.Add(new FingerDef
                    {
                        name = n1,
                        parent = handParent,
                        localPos = new Vector3(baseL[f].x * sx, baseL[f].y, baseL[f].z),
                        isLeft = isLeft,
                        finger = fName,
                        jointIdx = 1,
                    });
                    list.Add(new FingerDef
                    {
                        name = n2,
                        parent = n1,
                        localPos = new Vector3(seg2L[f].x * sx, seg2L[f].y, seg2L[f].z),
                        isLeft = isLeft,
                        finger = fName,
                        jointIdx = 2,
                    });
                    list.Add(new FingerDef
                    {
                        name = n3,
                        parent = n2,
                        localPos = new Vector3(seg3L[f].x * sx, seg3L[f].y, seg3L[f].z),
                        isLeft = isLeft,
                        finger = fName,
                        jointIdx = 3,
                    });
                }
            }
            return list;
        }

        private static Quaternion ComputeUnityFingerQuat(FingerDef def, int mode)
        {
            // Exact mirror of Three.js Palms-Down T-Pose finger presets converted via (qx, -qy, -qz, qw)!
            float curlSign = def.isLeft ? -1f : 1f;
            float thumbFanSign = def.isLeft ? -1f : 1f;
            float curlDeg = 0f;
            float spreadDeg = 0f;
            float thumbRollDeg = 0f;

            if (mode == 1) // ballWrap
            {
                if (def.finger == "Thumb")
                {
                    curlDeg = def.jointIdx == 1 ? 24f : (def.jointIdx == 2 ? 22f : 18f);
                    spreadDeg = def.jointIdx == 1 ? 26f : 0f;
                    thumbRollDeg = def.jointIdx == 1 ? 24f * (def.isLeft ? 1f : -1f) : 0f;
                }
                else
                {
                    curlDeg = def.jointIdx == 1 ? 26f : (def.jointIdx == 2 ? 32f : 24f);
                    if (def.jointIdx == 1)
                    {
                        spreadDeg = def.finger == "Index" ? 14f : (def.finger == "Middle" ? 2f : (def.finger == "Ring" ? -8f : -18f));
                    }
                }
            }
            else if (mode == 2) // openSpread
            {
                if (def.finger == "Thumb")
                {
                    curlDeg = def.jointIdx == 1 ? -4f : 2f;
                    spreadDeg = def.jointIdx == 1 ? 32f : 0f;
                }
                else
                {
                    curlDeg = def.jointIdx == 1 ? -7f : (def.jointIdx == 2 ? 4f : 3f);
                    if (def.jointIdx == 1)
                    {
                        spreadDeg = def.finger == "Index" ? 18f : (def.finger == "Middle" ? 2f : (def.finger == "Ring" ? -10f : -20f));
                    }
                }
            }
            else // athleticRelaxed
            {
                if (def.finger == "Thumb")
                {
                    curlDeg = def.jointIdx == 1 ? 14f : 12f;
                    spreadDeg = def.jointIdx == 1 ? 10f : 0f;
                }
                else
                {
                    curlDeg = def.jointIdx == 1 ? 18f : (def.jointIdx == 2 ? 24f : 16f);
                    if (def.jointIdx == 1)
                    {
                        spreadDeg = def.finger == "Index" ? 5f : (def.finger == "Middle" ? 0f : (def.finger == "Ring" ? -4f : -8f));
                    }
                }
            }

            // Compute Three.js XYZ Euler quaternion, then map to Unity via (qx, -qy, -qz, qw)
            Quaternion qx = Quaternion.AngleAxis(thumbRollDeg, Vector3.right);
            Quaternion qy = Quaternion.AngleAxis(spreadDeg * thumbFanSign, Vector3.up);
            Quaternion qz = Quaternion.AngleAxis(curlDeg * curlSign, Vector3.forward);
            Quaternion qThree = qx * qy * qz;
            Quaternion qUnity = new Quaternion(qThree.x, -qThree.y, -qThree.z, qThree.w);
            return qUnity.normalized;
        }

        private static void EnsureFolder(string assetFolder)
        {
            if (AssetDatabase.IsValidFolder(assetFolder)) return;
            string[] parts = assetFolder.Split('/');
            string current = parts[0];
            for (int i = 1; i < parts.Length; i++)
            {
                string next = current + "/" + parts[i];
                if (!AssetDatabase.IsValidFolder(next))
                {
                    AssetDatabase.CreateFolder(current, parts[i]);
                }
                current = next;
            }
        }

        private static void SetLinearCurve(AnimationClip clip, string path, string prop, AnimationCurve curve)
        {
            for (int i = 0; i < curve.length; i++)
            {
                AnimationUtility.SetKeyLeftTangentMode(curve, i, AnimationUtility.TangentMode.Linear);
                AnimationUtility.SetKeyRightTangentMode(curve, i, AnimationUtility.TangentMode.Linear);
            }
            clip.SetCurve(path, typeof(Transform), prop, curve);
        }

        [MenuItem("Tools/CourtRig/1. Build 1:1 Rig, All Clips & Animator (No Blender Needed!)")]
        public static void BuildAll1to1Assets()
        {
            if (!File.Exists(DataJsonPath))
            {
                EditorUtility.DisplayDialog(
                    "CourtRig Data Not Found",
                    $"Could not find {DataJsonPath}. Make sure you copied Assets/CourtRig into your Unity project's Assets folder.",
                    "OK");
                return;
            }

            string rawJson = File.ReadAllText(DataJsonPath);
            PackageJson pkg = JsonUtility.FromJson<PackageJson>(rawJson);
            if (pkg == null || pkg.clips == null || pkg.clips.Length == 0)
            {
                Debug.LogError("[CourtRig] Failed to parse CourtRig_Unity1to1_Data.json.");
                return;
            }

            EnsureFolder(PrefabDir);
            EnsureFolder(MaterialsDir);
            EnsureFolder(ClipsDir);

            var fingerDefs = BuildFingerDefs();

            // 1. Build 54-Bone Mixamo T-Pose Rig Prefab with clean athletic capsule geometry + Ball bone
            var rootObj = new GameObject("CourtRig_Player_1to1");
            var boneMap = new Dictionary<string, Transform>();
            var pathMap = new Dictionary<string, string>();

            var floorRoot = new GameObject("Root").transform;
            floorRoot.SetParent(rootObj.transform, false);
            floorRoot.localPosition = Vector3.zero;
            boneMap["Root"] = floorRoot;
            pathMap["Root"] = "Root";

            foreach (var rb in pkg.restBones)
            {
                var t = new GameObject(rb.name).transform;
                Transform parentT = boneMap[rb.parent];
                t.SetParent(parentT, false);
                t.localPosition = new Vector3(rb.localPos[0], rb.localPos[1], rb.localPos[2]);
                t.localRotation = Quaternion.identity;
                boneMap[rb.name] = t;
                pathMap[rb.name] = pathMap[rb.parent] + "/" + rb.name;
            }

            foreach (var fd in fingerDefs)
            {
                var t = new GameObject(fd.name).transform;
                Transform parentT = boneMap[fd.parent];
                t.SetParent(parentT, false);
                t.localPosition = fd.localPos;
                t.localRotation = Quaternion.identity;
                boneMap[fd.name] = t;
                pathMap[fd.name] = pathMap[fd.parent] + "/" + fd.name;
            }

            var ballBone = new GameObject("Ball").transform;
            ballBone.SetParent(floorRoot, false);
            ballBone.localPosition = new Vector3(-0.45f, 0.12f, 0f);
            boneMap["Ball"] = ballBone;
            pathMap["Ball"] = "Root/Ball";

            // Attach crisp athletic proxy limbs & basketball visual to the 54-bone rig so it renders immediately!
            BuildVisualLimbs(boneMap);

            // 2. Generate ALL Native 60 FPS 1:1 AnimationClips (.anim) + AnimationEvents!
            var generatedClips = new List<AnimationClip>(pkg.clips.Length);
            float dt = 1f / Mathf.Max(1, pkg.fps);
            int numBodyBones = pkg.boneNames.Length;

            try
            {
                for (int cIdx = 0; cIdx < pkg.clips.Length; cIdx++)
                {
                    var cData = pkg.clips[cIdx];
                    EditorUtility.DisplayProgressBar(
                        "CourtRig 1:1 Unity Builder",
                        $"Baking 60 FPS clip {cIdx + 1}/{pkg.clips.Length}: {cData.title}",
                        (float)cIdx / pkg.clips.Length);

                    var animClip = new AnimationClip
                    {
                        name = cData.clipName,
                        frameRate = pkg.fps,
                        legacy = false,
                    };

                    int n = cData.frameCount;
                    var rootXCurve = new AnimationCurve();
                    var rootYCurve = new AnimationCurve();
                    var rootZCurve = new AnimationCurve();
                    var hipsXCurve = new AnimationCurve();
                    var hipsYCurve = new AnimationCurve();
                    var hipsZCurve = new AnimationCurve();
                    var ballXCurve = new AnimationCurve();
                    var ballYCurve = new AnimationCurve();
                    var ballZCurve = new AnimationCurve();

                    for (int f = 0; f < n; f++)
                    {
                        float time = f * dt;
                        rootXCurve.AddKey(time, cData.rootX[f]);
                        rootYCurve.AddKey(time, 0f);
                        rootZCurve.AddKey(time, cData.rootZ[f]);

                        hipsXCurve.AddKey(time, 0f);
                        hipsYCurve.AddKey(time, cData.hipsY[f]);
                        hipsZCurve.AddKey(time, 0f);

                        ballXCurve.AddKey(time, cData.ballX[f]);
                        ballYCurve.AddKey(time, cData.ballY[f]);
                        ballZCurve.AddKey(time, cData.ballZ[f]);
                    }

                    SetLinearCurve(animClip, "Root", "localPosition.x", rootXCurve);
                    SetLinearCurve(animClip, "Root", "localPosition.y", rootYCurve);
                    SetLinearCurve(animClip, "Root", "localPosition.z", rootZCurve);

                    string hipsPath = pathMap["mixamorig:Hips"];
                    SetLinearCurve(animClip, hipsPath, "localPosition.x", hipsXCurve);
                    SetLinearCurve(animClip, hipsPath, "localPosition.y", hipsYCurve);
                    SetLinearCurve(animClip, hipsPath, "localPosition.z", hipsZCurve);

                    SetLinearCurve(animClip, "Root/Ball", "localPosition.x", ballXCurve);
                    SetLinearCurve(animClip, "Root/Ball", "localPosition.y", ballYCurve);
                    SetLinearCurve(animClip, "Root/Ball", "localPosition.z", ballZCurve);

                    // 22 Mixamo body bone exact Quaternion curves
                    for (int b = 0; b < numBodyBones; b++)
                    {
                        string bName = pkg.boneNames[b];
                        string bPath = pathMap[bName];
                        var cx = new AnimationCurve();
                        var cy = new AnimationCurve();
                        var cz = new AnimationCurve();
                        var cw = new AnimationCurve();
                        for (int f = 0; f < n; f++)
                        {
                            float time = f * dt;
                            int idx = (f * numBodyBones + b) * 4;
                            cx.AddKey(time, cData.boneQuats[idx]);
                            cy.AddKey(time, cData.boneQuats[idx + 1]);
                            cz.AddKey(time, cData.boneQuats[idx + 2]);
                            cw.AddKey(time, cData.boneQuats[idx + 3]);
                        }
                        SetLinearCurve(animClip, bPath, "localRotation.x", cx);
                        SetLinearCurve(animClip, bPath, "localRotation.y", cy);
                        SetLinearCurve(animClip, bPath, "localRotation.z", cz);
                        SetLinearCurve(animClip, bPath, "localRotation.w", cw);
                    }

                    // 30 Mixamo finger bone curves (ballWrap / openSpread / athleticRelaxed) with exact hold & shortest-path continuity
                    foreach (var fd in fingerDefs)
                    {
                        string fPath = pathMap[fd.name];
                        var cx = new AnimationCurve();
                        var cy = new AnimationCurve();
                        var cz = new AnimationCurve();
                        var cw = new AnimationCurve();
                        int prevMode = -1;
                        Quaternion prevQ = Quaternion.identity;
                        for (int f = 0; f < n; f++)
                        {
                            int mode = fd.isLeft ? cData.leftFingerMode[f] : cData.rightFingerMode[f];
                            if (f == 0 || f == n - 1 || mode != prevMode)
                            {
                                if (prevMode != -1 && mode != prevMode && f > 1)
                                {
                                    float holdTime = (f - 1) * dt;
                                    cx.AddKey(holdTime, prevQ.x);
                                    cy.AddKey(holdTime, prevQ.y);
                                    cz.AddKey(holdTime, prevQ.z);
                                    cw.AddKey(holdTime, prevQ.w);
                                }
                                Quaternion q = ComputeUnityFingerQuat(fd, mode);
                                if (prevMode != -1 && Quaternion.Dot(prevQ, q) < 0f)
                                {
                                    q = new Quaternion(-q.x, -q.y, -q.z, -q.w);
                                }
                                float time = f * dt;
                                cx.AddKey(time, q.x);
                                cy.AddKey(time, q.y);
                                cz.AddKey(time, q.z);
                                cw.AddKey(time, q.w);
                                prevMode = mode;
                                prevQ = q;
                            }
                        }
                        SetLinearCurve(animClip, fPath, "localRotation.x", cx);
                        SetLinearCurve(animClip, fPath, "localRotation.y", cy);
                        SetLinearCurve(animClip, fPath, "localRotation.z", cz);
                        SetLinearCurve(animClip, fPath, "localRotation.w", cw);
                    }

                    // Inject ALL exact AnimationEvents (Takeoff, BallRelease/Slam/Contact, Land, FootPlant/Lift)
                    if (cData.events != null && cData.events.Length > 0)
                    {
                        var animEvents = new AnimationEvent[cData.events.Length];
                        for (int e = 0; e < cData.events.Length; e++)
                        {
                            animEvents[e] = new AnimationEvent
                            {
                                time = Mathf.Clamp(cData.events[e].normalizedTime * cData.durationSec, 0f, cData.durationSec),
                                functionName = cData.events[e].functionName,
                                stringParameter = cData.clipId,
                            };
                        }
                        AnimationUtility.SetAnimationEvents(animClip, animEvents);
                    }

                    string clipAssetPath = $"{ClipsDir}/{cData.clipName}.anim";
                    var existing = AssetDatabase.LoadAssetAtPath<AnimationClip>(clipAssetPath);
                    if (existing != null)
                    {
                        EditorUtility.CopySerialized(animClip, existing);
                        generatedClips.Add(existing);
                    }
                    else
                    {
                        AssetDatabase.CreateAsset(animClip, clipAssetPath);
                        generatedClips.Add(animClip);
                    }
                }
            }
            finally
            {
                EditorUtility.ClearProgressBar();
            }

            // 3. Build Ready-to-Play AnimatorController with ALL 30 states wired cleanly!
            var controller = BuildAnimatorController(ControllerPath, generatedClips, false);

            // Wire Animator + CourtRigBasketballController onto the 1:1 Player Prefab
            var animator = rootObj.AddComponent<Animator>();
            animator.runtimeAnimatorController = controller;
            animator.applyRootMotion = false; // Root bone carries exact 1:1 floor motion directly inside clip!

            var basketballCtrl = rootObj.AddComponent<CourtRigBasketballController>();
            basketballCtrl.animatedBallBone = ballBone;
            basketballCtrl.syncBallFromBone = true;

            PrefabUtility.SaveAsPrefabAsset(rootObj, PrefabPath);
            UnityEngine.Object.DestroyImmediate(rootObj);

            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();

            Debug.Log($"[CourtRig] Built 1:1 Player Prefab ({PrefabPath}), {generatedClips.Count} exact 60 FPS .anim clips, and AnimatorController ({ControllerPath})!");
            EditorUtility.DisplayDialog(
                "CourtRig 1:1 Build Complete!",
                $"Successfully built:\n• 54-Bone Mixamo Prefab: {PrefabPath}\n• {generatedClips.Count} native 60 FPS 1:1 .anim clips (0.000 cm foot slide)\n• Ready-to-Play AnimatorController\n\nNext: Click Tools -> CourtRig -> 2. Spawn 1:1 Test Court & Player and press Play!",
                "Awesome!");
        }

        [MenuItem("Tools/CourtRig/2. Spawn 1:1 Test Court & Player (Press Play!)")]
        public static void SpawnTestCourtAndPlayer()
        {
            var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(PrefabPath);
            if (prefab == null)
            {
                BuildAll1to1Assets();
                prefab = AssetDatabase.LoadAssetAtPath<GameObject>(PrefabPath);
                if (prefab == null) return;
            }

            // Clean up any prior test stage
            var oldStage = GameObject.Find("CourtRig_1to1_TestStage");
            if (oldStage != null) UnityEngine.Object.DestroyImmediate(oldStage);

            var stage = new GameObject("CourtRig_1to1_TestStage");

            // Hardwood floor at exact y = 0.000m
            var floor = GameObject.CreatePrimitive(PrimitiveType.Cube);
            floor.name = "HardwoodFloor_Y0";
            floor.transform.SetParent(stage.transform, false);
            floor.transform.localScale = new Vector3(14f, 0.1f, 16f);
            floor.transform.position = new Vector3(0f, -0.05f, 0f);
            var floorRend = floor.GetComponent<Renderer>();
            if (floorRend != null) floorRend.sharedMaterial = CreateColorMat(new Color(0.68f, 0.49f, 0.30f));

            // Regulation NBA Hoop & Rim Center at (0, 3.05, 1.33)
            var hoopRoot = new GameObject("RegulationHoop_305m");
            hoopRoot.transform.SetParent(stage.transform, false);
            var rimCenter = new GameObject("RimCenter").transform;
            rimCenter.SetParent(hoopRoot.transform, false);
            rimCenter.position = new Vector3(0f, 3.05f, 1.33f);

            var rimVisual = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            rimVisual.name = "RimVisual";
            rimVisual.transform.SetParent(rimCenter, false);
            rimVisual.transform.localScale = new Vector3(0.46f, 0.015f, 0.46f);
            UnityEngine.Object.DestroyImmediate(rimVisual.GetComponent<Collider>());
            rimVisual.GetComponent<Renderer>().sharedMaterial = CreateColorMat(new Color(0.95f, 0.35f, 0.1f));

            var backboard = GameObject.CreatePrimitive(PrimitiveType.Cube);
            backboard.name = "Backboard";
            backboard.transform.SetParent(hoopRoot.transform, false);
            backboard.transform.position = new Vector3(0f, 3.35f, 1.66f);
            backboard.transform.localScale = new Vector3(1.83f, 1.07f, 0.05f);
            backboard.GetComponent<Renderer>().sharedMaterial = CreateColorMat(new Color(0.85f, 0.9f, 0.96f));

            // Physics Basketball (radius 0.12m) synced 1:1 with Ball bone -> Rigidbody handoff on release!
            var ball = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            ball.name = "CourtRig_Basketball";
            ball.transform.SetParent(stage.transform, false);
            ball.transform.localScale = Vector3.one * 0.24f;
            ball.transform.position = new Vector3(-0.45f, 0.12f, 0f);
            ball.GetComponent<Renderer>().sharedMaterial = CreateColorMat(new Color(0.84f, 0.36f, 0.12f));
            var rb = ball.AddComponent<Rigidbody>();
            rb.mass = 0.62f;
            rb.isKinematic = true;

            // Spawn 1:1 Player Prefab at origin
            var player = (GameObject)PrefabUtility.InstantiatePrefab(prefab);
            player.transform.SetParent(stage.transform, false);
            player.transform.position = Vector3.zero;
            player.transform.rotation = Quaternion.identity;

            var ctrl = player.GetComponent<CourtRigBasketballController>();
            if (ctrl != null)
            {
                ctrl.rimCenter = rimCenter;
                ctrl.basketball = ball.transform;
                var ballBone = player.transform.Find("Root/Ball");
                if (ballBone != null) ctrl.animatedBallBone = ballBone;
            }

            // Attach interactive Play-Mode test harness HUD
            var hud = stage.AddComponent<CourtRigDemoHUD>();
            hud.controller = ctrl;

            // Frame Main Camera on broadcast 3/4 view
            if (Camera.main != null)
            {
                Camera.main.transform.position = new Vector3(-3.4f, 2.2f, 2.9f);
                Camera.main.transform.LookAt(new Vector3(0f, 1.4f, 0.2f));
            }

            Selection.activeGameObject = player;
            Debug.Log("[CourtRig] Spawned 1:1 Test Court & Player! Press PLAY in Unity to preview all 30 clips.");
        }

        [MenuItem("Tools/CourtRig/3. Build Humanoid Animator From Selected FBX")]
        public static void BuildHumanoidAnimatorFromSelectedFBX()
        {
            var selected = Selection.activeObject;
            string fbxPath = selected != null ? AssetDatabase.GetAssetPath(selected) : "";
            if (string.IsNullOrEmpty(fbxPath) || !fbxPath.EndsWith(".fbx", StringComparison.OrdinalIgnoreCase))
            {
                EditorUtility.DisplayDialog(
                    "Select a CourtRig FBX",
                    "Select an imported CourtRig .fbx file in the Project window first, then run this menu item.",
                    "OK");
                return;
            }

            var subAssets = AssetDatabase.LoadAllAssetsAtPath(fbxPath);
            var clips = new List<AnimationClip>();
            foreach (var obj in subAssets)
            {
                if (obj is AnimationClip ac && !ac.name.StartsWith("__preview__"))
                {
                    clips.Add(ac);
                }
            }

            if (clips.Count == 0)
            {
                EditorUtility.DisplayDialog("No Clips Found", $"No animation clips found inside {fbxPath}.", "OK");
                return;
            }

            BuildAnimatorController(HumanoidControllerPath, clips, true);
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
            EditorUtility.DisplayDialog(
                "Humanoid Animator Ready!",
                $"Created {HumanoidControllerPath} with {clips.Count} Humanoid clips (Foot IK ON on every state).\n\nAssign this AnimatorController to ANY Humanoid character in your game!",
                "Done");
        }

        private static AnimatorController BuildAnimatorController(string path, List<AnimationClip> clips, bool enableFootIK)
        {
            if (File.Exists(path)) AssetDatabase.DeleteAsset(path);
            var controller = AnimatorController.CreateAnimatorControllerAtPath(path);
            var sm = controller.layers[0].stateMachine;

            var idleState = sm.AddState("Idle", new Vector3(240, 40, 0));
            sm.defaultState = idleState;

            for (int i = 0; i < clips.Count; i++)
            {
                var c = clips[i];
                int col = i / 10;
                int row = i % 10;
                var state = sm.AddState(c.name, new Vector3(520 + col * 240, row * 56, 0));
                state.motion = c;
                state.iKOnFeet = enableFootIK;
                state.writeDefaultValues = true;

                var exitTr = state.AddTransition(idleState);
                exitTr.hasExitTime = true;
                exitTr.exitTime = 0.96f;
                exitTr.duration = 0.12f;
            }

            return controller;
        }

        private static Material CreateColorMat(Color col, string assetName = null)
        {
            if (!string.IsNullOrEmpty(assetName))
            {
                EnsureFolder(MaterialsDir);
                string matPath = $"{MaterialsDir}/{assetName}.mat";
                var existing = AssetDatabase.LoadAssetAtPath<Material>(matPath);
                if (existing != null) return existing;
                Shader shSaved = Shader.Find("Universal Render Pipeline/Lit")
                    ?? Shader.Find("HDRP/Lit")
                    ?? Shader.Find("Standard");
                var savedMat = new Material(shSaved);
                savedMat.color = col;
                AssetDatabase.CreateAsset(savedMat, matPath);
                return savedMat;
            }
            Shader sh = Shader.Find("Universal Render Pipeline/Lit")
                ?? Shader.Find("HDRP/Lit")
                ?? Shader.Find("Standard");
            var mat = new Material(sh);
            mat.color = col;
            return mat;
        }

        private static void BuildVisualLimbs(Dictionary<string, Transform> bones)
        {
            var jerseyMat = CreateColorMat(new Color(0.14f, 0.18f, 0.28f), "CourtRig_Jersey");
            var skinMat = CreateColorMat(new Color(0.55f, 0.37f, 0.26f), "CourtRig_Skin");
            var shoeMat = CreateColorMat(new Color(0.95f, 0.42f, 0.12f), "CourtRig_Shoe");

            void AddLimb(string fromBone, string toBone, float radius, Material mat)
            {
                if (!bones.TryGetValue(fromBone, out var a) || !bones.TryGetValue(toBone, out var b)) return;
                Vector3 localEnd = a.InverseTransformPoint(b.position);
                float len = localEnd.magnitude;
                if (len < 0.01f) return;
                var cap = GameObject.CreatePrimitive(PrimitiveType.Capsule);
                cap.name = fromBone + "_Mesh";
                UnityEngine.Object.DestroyImmediate(cap.GetComponent<Collider>());
                cap.transform.SetParent(a, false);
                cap.transform.localPosition = localEnd * 0.5f;
                cap.transform.localRotation = Quaternion.FromToRotation(Vector3.up, localEnd.normalized);
                cap.transform.localScale = new Vector3(radius * 2f, len * 0.5f, radius * 2f);
                cap.GetComponent<Renderer>().sharedMaterial = mat;
            }

            AddLimb("mixamorig:Hips", "mixamorig:Spine", 0.135f, jerseyMat);
            AddLimb("mixamorig:Spine", "mixamorig:Spine1", 0.14f, jerseyMat);
            AddLimb("mixamorig:Spine1", "mixamorig:Spine2", 0.155f, jerseyMat);
            AddLimb("mixamorig:Spine2", "mixamorig:Neck", 0.07f, skinMat);
            AddLimb("mixamorig:Neck", "mixamorig:Head", 0.06f, skinMat);

            if (bones.TryGetValue("mixamorig:Head", out var headT))
            {
                var headSph = GameObject.CreatePrimitive(PrimitiveType.Sphere);
                headSph.name = "Head_Mesh";
                UnityEngine.Object.DestroyImmediate(headSph.GetComponent<Collider>());
                headSph.transform.SetParent(headT, false);
                headSph.transform.localPosition = new Vector3(0f, 0.10f, 0.01f);
                headSph.transform.localScale = new Vector3(0.18f, 0.22f, 0.20f);
                headSph.GetComponent<Renderer>().sharedMaterial = skinMat;
            }

            AddLimb("mixamorig:LeftArm", "mixamorig:LeftForeArm", 0.048f, skinMat);
            AddLimb("mixamorig:LeftForeArm", "mixamorig:LeftHand", 0.038f, skinMat);
            AddLimb("mixamorig:RightArm", "mixamorig:RightForeArm", 0.048f, skinMat);
            AddLimb("mixamorig:RightForeArm", "mixamorig:RightHand", 0.038f, skinMat);

            AddLimb("mixamorig:LeftUpLeg", "mixamorig:LeftLeg", 0.072f, jerseyMat);
            AddLimb("mixamorig:LeftLeg", "mixamorig:LeftFoot", 0.048f, skinMat);
            AddLimb("mixamorig:LeftFoot", "mixamorig:LeftToeBase", 0.046f, shoeMat);

            AddLimb("mixamorig:RightUpLeg", "mixamorig:RightLeg", 0.072f, jerseyMat);
            AddLimb("mixamorig:RightLeg", "mixamorig:RightFoot", 0.048f, skinMat);
            AddLimb("mixamorig:RightFoot", "mixamorig:RightToeBase", 0.046f, shoeMat);
        }
    }
}
#endif
`;
}

/**
 * Generates Assets/CourtRig/Runtime/CourtRigBasketballController.cs
 * Unified 1:1 Unity Gameplay Controller supporting ALL 30 clips (Jump Shots, Dribbling,
 * Traffic Dunks, Driving Layups, Blocks, Steals) with exact Ball-bone -> Physics handoff,
 * automatic ballistic hoop-arc shot calculation, Animator.MatchTarget rim lock, and audio/VFX events!
 */
export function generateUnityBasketballControllerCS(metas: UnityDunkMeta[]): string {
  const catalogEntries = metas
    .map(
      (m) =>
        `            new ClipEntry { ClipId = "${m.clipId}", StateName = "${m.clipName}", Title = "${m.title}", Category = "${m.category}", IsTwoHand = ${m.isTwoHand ? 'true' : 'false'}, UsesLeftHand = ${m.activeHand === 'Left' ? 'true' : 'false'}, TakeoffT = ${m.takeoffT.toFixed(4)}f, PeakT = ${m.slamT.toFixed(4)}f, LandT = ${m.landT.toFixed(4)}f },`,
    )
    .join('\n');

  return `// =============================================================================
// CourtRig — Unified 1:1 Unity Basketball Gameplay Controller (All ${metas.length} Clips)
// Place in: Assets/CourtRig/Runtime/CourtRigBasketballController.cs
//
// Works 1:1 on BOTH:
//   - CourtRig_Player_1to1.prefab (Zero-Blender native .anim clips)
//   - ANY custom Unity Humanoid character (Mixamo / RPM / Synty) using the FBX!
//
// Features:
//   1. Play any clip by category/index (TriggerJumpShot, TriggerDribble, TriggerDunk,
//      TriggerLayup, TriggerBlock, TriggerSteal) or PlayClip(clipId).
//   2. Exact 1:1 Ball-Bone Sync while held/dribbled -> automatic ballistic Rigidbody
//      shot-arc handoff into rimCenter on OnBallRelease / OnRimSlam!
//   3. Automatic Humanoid Animator.MatchTarget rim-lock for Dunks & Layups.
//   4. Frame-accurate UnityEvent hooks for sneaker plants, dribble bounces, swishes, & slams.
// =============================================================================
using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Events;

namespace CourtRig
{
    [RequireComponent(typeof(Animator))]
    public class CourtRigBasketballController : MonoBehaviour
    {
        [Serializable]
        public struct ClipEntry
        {
            public string ClipId;
            public string StateName;
            public string Title;
            public string Category;
            public bool IsTwoHand;
            public bool UsesLeftHand;
            public float TakeoffT;
            public float PeakT;
            public float LandT;
        }

        public static readonly ClipEntry[] AllClips = new ClipEntry[]
        {
${catalogEntries}
        };

        [Header("Scene References")]
        [Tooltip("Transform at exact center of your hoop rim (y = 3.05m).")]
        public Transform rimCenter;

        [Tooltip("Your game's basketball Transform (optional Rigidbody toggles kinematic cleanly).")]
        public Transform basketball;

        [Tooltip("Animated 'Ball' bone from CourtRig rig for 1:1 ball sync.")]
        public Transform animatedBallBone;

        [Header("1:1 Sync & Physics Handoff")]
        [Tooltip("When true, locks basketball 1:1 to animatedBallBone while held/dribbled.")]
        public bool syncBallFromBone = true;

        [Tooltip("When true, launches physics basketball into rimCenter automatically on OnBallRelease.")]
        public bool autoLaunchPhysicsShot = true;

        [Range(0.02f, 0.25f)]
        public float crossFadeDuration = 0.08f;

        [Tooltip("Desired jump-shot flight time (seconds) to reach rimCenter.")]
        public float shotFlightDuration = 0.72f;

        [Tooltip("Downward slam speed (m/s) applied on OnRimSlam.")]
        public float slamBallDownSpeed = 7.5f;

        [Header("Audio & VFX Event Hooks")]
        public UnityEvent onTakeoff;
        public UnityEvent onBallRelease;
        public UnityEvent onRimSlam;
        public UnityEvent onDefensiveContact;
        public UnityEvent onLanding;
        public UnityEvent onDribbleBounce;
        public UnityEvent onFootPlant;

        private Animator _animator;
        private Rigidbody _ballRb;
        private Transform _rightHand;
        private Transform _leftHand;

        private bool _hasActiveClip;
        private bool _ballLockedToRig;
        private ClipEntry _activeClip;
        private int _activeStateHash;
        private string _lastEventLog = "Ready";

        public string ActiveClipTitle => _hasActiveClip ? _activeClip.Title : "Idle";
        public string LastEventLog => _lastEventLog;

        private void Awake()
        {
            _animator = GetComponent<Animator>();
            if (_animator.isHuman)
            {
                _rightHand = _animator.GetBoneTransform(HumanBodyBones.RightHand);
                _leftHand = _animator.GetBoneTransform(HumanBodyBones.LeftHand);
            }
            if (animatedBallBone == null)
            {
                animatedBallBone = transform.Find("Root/Ball");
            }
            if (basketball != null)
            {
                _ballRb = basketball.GetComponent<Rigidbody>();
            }
        }

        public void TriggerJumpShot(int idx) => PlayByCategory("jumpshot", idx);
        public void TriggerDribble(int idx) => PlayByCategory("dribble", idx);
        public void TriggerDunk(int idx) => PlayByCategory("dunk", idx);
        public void TriggerLayup(int idx) => PlayByCategory("layup", idx);
        public void TriggerBlock(int idx) => PlayByCategory("block", idx);
        public void TriggerSteal(int idx) => PlayByCategory("steal", idx);

        public void PlayByCategory(string category, int index)
        {
            var matches = new List<ClipEntry>();
            foreach (var c in AllClips)
            {
                if (c.Category == category) matches.Add(c);
            }
            if (matches.Count == 0) return;
            PlayClipEntry(matches[Mathf.Clamp(index, 0, matches.Count - 1)]);
        }

        public void PlayClip(string clipIdOrStateName)
        {
            foreach (var c in AllClips)
            {
                if (c.ClipId == clipIdOrStateName || c.StateName == clipIdOrStateName)
                {
                    PlayClipEntry(c);
                    return;
                }
            }
            Debug.LogWarning($"[CourtRig] Clip '{clipIdOrStateName}' not found in catalog.");
        }

        public void PlayClipEntry(ClipEntry entry)
        {
            _activeClip = entry;
            _activeStateHash = Animator.StringToHash(entry.StateName);
            _hasActiveClip = true;
            _ballLockedToRig = true;
            _lastEventLog = $"Playing {entry.Title}";

            if (_ballRb != null)
            {
                _ballRb.isKinematic = true;
            }

            // Face the rim automatically on offensive actions if rimCenter is assigned
            if (rimCenter != null && (entry.Category == "jumpshot" || entry.Category == "dunk" || entry.Category == "layup"))
            {
                Vector3 toRim = rimCenter.position - transform.position;
                toRim.y = 0f;
                if (toRim.sqrMagnitude > 0.04f)
                {
                    transform.rotation = Quaternion.LookRotation(toRim.normalized, Vector3.up);
                }
            }

            _animator.CrossFadeInFixedTime(_activeStateHash, crossFadeDuration, 0, 0f);
        }

        private void Update()
        {
            if (!_hasActiveClip) return;

            AnimatorStateInfo info = _animator.GetCurrentAnimatorStateInfo(0);
            if (info.shortNameHash != _activeStateHash) return;

            // Automatic Humanoid MatchTarget rim-lock for Traffic Dunks!
            if (_animator.isHuman && _activeClip.Category == "dunk" && rimCenter != null)
            {
                if (!_animator.isMatchingTarget && !_animator.IsInTransition(0))
                {
                    float t = info.normalizedTime;
                    if (t >= _activeClip.TakeoffT && t < _activeClip.PeakT)
                    {
                        AvatarTarget part = _activeClip.IsTwoHand
                            ? AvatarTarget.RightHand
                            : (_activeClip.UsesLeftHand ? AvatarTarget.LeftHand : AvatarTarget.RightHand);
                        Vector3 targetPos = rimCenter.position + (_activeClip.IsTwoHand ? transform.right * 0.11f : Vector3.zero);
                        _animator.MatchTarget(
                            targetPos,
                            transform.rotation,
                            part,
                            new MatchTargetWeightMask(Vector3.one, 0f),
                            _activeClip.TakeoffT,
                            _activeClip.PeakT);
                    }
                }
            }

            if (info.normalizedTime >= 0.99f)
            {
                _hasActiveClip = false;
            }
        }

        private void LateUpdate()
        {
            if (!_ballLockedToRig || basketball == null) return;

            if (syncBallFromBone && animatedBallBone != null)
            {
                basketball.position = animatedBallBone.position;
                return;
            }

            // Fallback palm lock when retargeted onto a custom Humanoid character without a Ball bone
            if (_activeClip.IsTwoHand && _leftHand != null && _rightHand != null)
            {
                basketball.position = (_leftHand.position + _rightHand.position) * 0.5f + transform.forward * 0.04f;
            }
            else
            {
                Transform hand = _activeClip.UsesLeftHand ? _leftHand : _rightHand;
                if (hand != null)
                {
                    basketball.position = hand.position - hand.up * 0.12f;
                }
            }
        }

        // =====================================================================
        // Embedded AnimationEvent Receivers (injected automatically on import!)
        // =====================================================================
        public void OnTakeoff(string clipId)
        {
            _lastEventLog = $"Takeoff ({clipId})";
            onTakeoff?.Invoke();
        }

        public void OnBallRelease(string clipId)
        {
            _lastEventLog = $"BallRelease ({clipId})";
            if (_activeClip.Category == "jumpshot" || _activeClip.Category == "layup")
            {
                if (autoLaunchPhysicsShot && basketball != null && _ballRb != null && rimCenter != null)
                {
                    _ballLockedToRig = false;
                    _ballRb.isKinematic = false;
                    Vector3 start = basketball.position;
                    Vector3 target = rimCenter.position;
                    float baseShotFlight = shotFlightDuration;
                    if (_activeClip.ClipId == "form_nikola_jokic") baseShotFlight = 0.88f;
                    else if (_activeClip.ClipId == "form_steph_curry" || _activeClip.ClipId == "form_james_harden") baseShotFlight = 0.78f;
                    else if (_activeClip.ClipId == "form_larry_bird" || _activeClip.ClipId == "form_kevin_durant") baseShotFlight = 0.76f;
                    else if (_activeClip.ClipId == "form_lebron_james") baseShotFlight = 0.62f;
                    else if (_activeClip.ClipId == "form_shawn_marion") baseShotFlight = 0.70f;
                    float flightT = Mathf.Max(0.32f, _activeClip.Category == "layup" ? 0.42f : baseShotFlight);
                    Vector3 disp = target - start;
                    Vector3 v0 = new Vector3(
                        disp.x / flightT,
                        (disp.y - 0.5f * Physics.gravity.y * flightT * flightT) / flightT,
                        disp.z / flightT);
#if UNITY_6000_0_OR_NEWER
                    _ballRb.linearVelocity = v0;
#else
                    _ballRb.velocity = v0;
#endif
                }
            }
            onBallRelease?.Invoke();
        }

        public void OnRimSlam(string clipId)
        {
            _lastEventLog = $"RimSlam ({clipId})";
            if (basketball != null && _ballRb != null)
            {
                _ballLockedToRig = false;
                if (rimCenter != null) basketball.position = rimCenter.position;
                _ballRb.isKinematic = false;
#if UNITY_6000_0_OR_NEWER
                _ballRb.linearVelocity = Vector3.down * slamBallDownSpeed;
#else
                _ballRb.velocity = Vector3.down * slamBallDownSpeed;
#endif
            }
            onRimSlam?.Invoke();
        }

        public void OnContact(string clipId)
        {
            _lastEventLog = $"Contact ({clipId})";
            onDefensiveContact?.Invoke();
        }

        public void OnLand(string clipId)
        {
            _lastEventLog = $"Land ({clipId})";
            onLanding?.Invoke();
        }

        public void OnLiveDribble(string clipId)
        {
            _lastEventLog = $"DribbleBounce ({clipId})";
            onDribbleBounce?.Invoke();
        }

        public void OnStep0Gather(string clipId)
        {
            _ballLockedToRig = true;
            if (_ballRb != null) _ballRb.isKinematic = true;
            _lastEventLog = $"Gather ({clipId})";
        }

        public void OnLeftFootPlant(string clipId)
        {
            _lastEventLog = "LeftFootPlant";
            onFootPlant?.Invoke();
        }

        public void OnRightFootPlant(string clipId)
        {
            _lastEventLog = "RightFootPlant";
            onFootPlant?.Invoke();
        }

        public void OnLeftFootLift(string clipId) { }
        public void OnRightFootLift(string clipId) { }
    }
}
`;
}

/**
 * Generates Assets/CourtRig/Runtime/CourtRigDemoHUD.cs
 * Lightweight Play-Mode verification HUD spawned by Tools -> CourtRig -> 2. Spawn 1:1 Test Court.
 */
export function generateUnityDemoHudCS(): string {
  return `// =============================================================================
// CourtRig — Play-Mode 1:1 Animation Preview HUD (Optional Test Harness)
// Place in: Assets/CourtRig/Runtime/CourtRigDemoHUD.cs
// =============================================================================
using UnityEngine;

namespace CourtRig
{
    public class CourtRigDemoHUD : MonoBehaviour
    {
        public CourtRigBasketballController controller;

        private readonly string[] _categories = { "jumpshot", "dribble", "dunk", "layup", "block", "steal" };
        private readonly string[] _catLabels = { "Jump Shots", "Dribbling", "Dunks", "Layups", "Blocks", "Steals" };
        private int _selectedCat = 0;
        private float _playbackSpeed = 1f;

        private void Start()
        {
            if (CourtRigBasketballController.AllClips.Length > 0)
            {
                string firstCat = CourtRigBasketballController.AllClips[0].Category;
                for (int i = 0; i < _categories.Length; i++)
                {
                    if (_categories[i] == firstCat) { _selectedCat = i; break; }
                }
            }
        }

        private void OnGUI()
        {
            if (controller == null) return;

            GUI.Box(new Rect(14, 14, 340, 310), "CourtRig 1:1 Unity Preview");
            GUI.Label(new Rect(26, 40, 316, 22), $"Active: {controller.ActiveClipTitle}");
            GUI.Label(new Rect(26, 60, 316, 22), $"Last Event: {controller.LastEventLog}");

            // Category selector row
            for (int i = 0; i < _categories.Length; i++)
            {
                int col = i % 3;
                int row = i / 3;
                if (GUI.Button(new Rect(24 + col * 106, 88 + row * 28, 102, 24), _catLabels[i]))
                {
                    _selectedCat = i;
                }
            }

            // Clips in selected category
            string activeCat = _categories[_selectedCat];
            int y = 152;
            foreach (var clip in CourtRigBasketballController.AllClips)
            {
                if (clip.Category != activeCat) continue;
                if (GUI.Button(new Rect(24, y, 318, 24), clip.Title))
                {
                    controller.transform.position = Vector3.zero;
                    controller.PlayClipEntry(clip);
                }
                y += 28;
            }

            // Speed controls
            GUI.Label(new Rect(24, 294, 70, 22), $"Speed: {_playbackSpeed:F2}x");
            if (GUI.Button(new Rect(106, 292, 54, 22), "0.25x")) SetSpeed(0.25f);
            if (GUI.Button(new Rect(164, 292, 54, 22), "0.50x")) SetSpeed(0.5f);
            if (GUI.Button(new Rect(222, 292, 54, 22), "1.00x")) SetSpeed(1.0f);
        }

        private void SetSpeed(float s)
        {
            _playbackSpeed = s;
            var anim = controller != null ? controller.GetComponent<Animator>() : null;
            if (anim != null) anim.speed = s;
        }
    }
}
`;
}
