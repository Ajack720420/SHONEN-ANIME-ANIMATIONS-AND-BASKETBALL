import { AnimationClipSpec, ClipCategory, TuningOptions } from './rigSpec';

export type UnityParameterType = 'Float' | 'Int' | 'Bool' | 'Trigger';

export type UnityTransitionConditionMode =
  | 'If'
  | 'IfNot'
  | 'Greater'
  | 'Less'
  | 'Equals'
  | 'NotEqual';

export interface UnityAnimatorParameter {
  name: string;
  type: UnityParameterType;
  defaultFloat: number;
  defaultInt: number;
  defaultBool: boolean;
}

export interface UnityTransitionCondition {
  parameter: string;
  mode: UnityTransitionConditionMode;
  threshold: number;
}

export interface UnityStateTransition {
  fromState: string;
  toState: string;
  hasExitTime: boolean;
  exitTime: number;
  duration: number;
  fixedDuration: boolean;
  offset: number;
  interruptionSource: 'None' | 'Source' | 'Destination' | 'SourceThenDestination';
  canTransitionToSelf: boolean;
  conditions: UnityTransitionCondition[];
}

export interface UnityAnimatorState {
  name: string;
  clipId: string | null;
  motionClipName: string;
  category: ClipCategory | 'locomotion';
  tag: string;
  speed: number;
  footIK: boolean;
  writeDefaultValues: boolean;
  mirror: boolean;
  position: [number, number];
  transitions: UnityStateTransition[];
}

export interface UnityAnimatorLayer {
  name: string;
  defaultWeight: number;
  iKPass: boolean;
  blendingMode: 'Override' | 'Additive';
  defaultState: string;
  entryPosition: [number, number];
  anyStatePosition: [number, number];
  exitPosition: [number, number];
  states: UnityAnimatorState[];
  anyStateTransitions: UnityStateTransition[];
}

export interface UnityDragDropSlot {
  stateName: string;
  expectedClipName: string;
  category: ClipCategory;
  triggerParameter: string;
  moveIndex: number;
  requiresBall: boolean;
  recommendedBlendSec: number;
}

export interface UnityAnimatorControllerSchema {
  $schema: string;
  schemaVersion: string;
  generator: string;
  controllerName: string;
  targetAssetPath: string;
  unityCompatibility: string[];
  recommendedImportSettings: {
    animationType: 'Humanoid';
    animationCompression: 'Off';
    resampleCurves: boolean;
    motionNodeName: 'Root';
    keepOriginalPositionY: boolean;
    keepOriginalPositionXZ: boolean;
    heightFromFeet: boolean;
    footIKOnStates: boolean;
  };
  parameters: UnityAnimatorParameter[];
  layers: UnityAnimatorLayer[];
  dragAndDropSlots: UnityDragDropSlot[];
}

const CATEGORY_TRIGGER_MAP: Record<
  ClipCategory,
  { trigger: string; tag: string; requiresBall: boolean; blendSec: number; exitTime: number }
> = {
  jumpshot: {
    trigger: 'TriggerJumpShot',
    tag: 'Offense_Shot',
    requiresBall: true,
    blendSec: 0.1,
    exitTime: 0.94,
  },
  dribble: {
    trigger: 'TriggerDribble',
    tag: 'Offense_Dribble',
    requiresBall: true,
    blendSec: 0.08,
    exitTime: 0.92,
  },
  dunk: {
    trigger: 'TriggerDunk',
    tag: 'Offense_Dunk',
    requiresBall: true,
    blendSec: 0.09,
    exitTime: 0.95,
  },
  layup: {
    trigger: 'TriggerLayup',
    tag: 'Offense_Layup',
    requiresBall: true,
    blendSec: 0.09,
    exitTime: 0.94,
  },
  block: {
    trigger: 'TriggerBlock',
    tag: 'Defense_Block',
    requiresBall: false,
    blendSec: 0.07,
    exitTime: 0.94,
  },
  steal: {
    trigger: 'TriggerSteal',
    tag: 'Defense_Steal',
    requiresBall: false,
    blendSec: 0.07,
    exitTime: 0.93,
  },
};

const CATEGORY_COLUMN_INDEX: Record<ClipCategory, number> = {
  jumpshot: 0,
  dribble: 1,
  dunk: 2,
  layup: 3,
  block: 4,
  steal: 5,
};

function getExportedClipName(clip: AnimationClipSpec, tuning: TuningOptions): string {
  const suffix = `${tuning.mirror ? '_Mirrored' : ''}${
    tuning.rootMotion ? '_RootMotion' : '_InPlace'
  }`;
  return `${clip.blenderName}${suffix}`;
}

/**
 * Builds a complete, strongly-typed Unity Animator Controller (.controller) JSON schema
 * with pre-configured parameters, state layout, AnyState entry transitions, dribble combo
 * chains (Dribble -> JumpShot / Dunk / Layup), and clean exit-time recovery back to Idle.
 */
export function buildUnityAnimatorControllerTemplate(
  clips: AnimationClipSpec[],
  tuning: TuningOptions,
  controllerName = 'CourtRig_Basketball_Controller',
): UnityAnimatorControllerSchema {
  const parameters: UnityAnimatorParameter[] = [
    { name: 'MoveSpeed', type: 'Float', defaultFloat: 0, defaultInt: 0, defaultBool: false },
    { name: 'MoveIndex', type: 'Int', defaultFloat: 0, defaultInt: 0, defaultBool: false },
    { name: 'HasBall', type: 'Bool', defaultFloat: 0, defaultInt: 0, defaultBool: true },
    { name: 'IsGrounded', type: 'Bool', defaultFloat: 0, defaultInt: 0, defaultBool: true },
    { name: 'TriggerJumpShot', type: 'Trigger', defaultFloat: 0, defaultInt: 0, defaultBool: false },
    { name: 'TriggerDribble', type: 'Trigger', defaultFloat: 0, defaultInt: 0, defaultBool: false },
    { name: 'TriggerDunk', type: 'Trigger', defaultFloat: 0, defaultInt: 0, defaultBool: false },
    { name: 'TriggerLayup', type: 'Trigger', defaultFloat: 0, defaultInt: 0, defaultBool: false },
    { name: 'TriggerBlock', type: 'Trigger', defaultFloat: 0, defaultInt: 0, defaultBool: false },
    { name: 'TriggerSteal', type: 'Trigger', defaultFloat: 0, defaultInt: 0, defaultBool: false },
    { name: 'CancelToIdle', type: 'Trigger', defaultFloat: 0, defaultInt: 0, defaultBool: false },
  ];

  // Track variation index (0..N) within each category for MoveIndex conditions
  const categoryCounter: Record<ClipCategory, number> = {
    jumpshot: 0,
    dribble: 0,
    dunk: 0,
    layup: 0,
    block: 0,
    steal: 0,
  };

  interface IndexedClipInfo {
    clip: AnimationClipSpec;
    stateName: string;
    moveIndex: number;
  }

  const indexedClips: IndexedClipInfo[] = clips.map((clip) => {
    const moveIndex = categoryCounter[clip.category];
    categoryCounter[clip.category] += 1;
    return {
      clip,
      stateName: getExportedClipName(clip, tuning),
      moveIndex,
    };
  });

  const offenseFinisherStates = indexedClips.filter(
    (entry) =>
      entry.clip.category === 'jumpshot' ||
      entry.clip.category === 'dunk' ||
      entry.clip.category === 'layup',
  );

  const states: UnityAnimatorState[] = [
    {
      name: 'Idle',
      clipId: null,
      motionClipName: '',
      category: 'locomotion',
      tag: 'Locomotion',
      speed: 1.0,
      footIK: true,
      writeDefaultValues: true,
      mirror: false,
      position: [240, 120],
      transitions: [],
    },
  ];

  const anyStateTransitions: UnityStateTransition[] = [];
  const dragAndDropSlots: UnityDragDropSlot[] = [];

  for (const { clip, stateName, moveIndex } of indexedClips) {
    const cfg = CATEGORY_TRIGGER_MAP[clip.category];
    const col = CATEGORY_COLUMN_INDEX[clip.category];
    const posX = 560 + col * 280;
    const posY = 40 + moveIndex * 72;

    const stateTransitions: UnityStateTransition[] = [
      // Automatic smooth recovery back to Idle at clip end
      {
        fromState: stateName,
        toState: 'Idle',
        hasExitTime: true,
        exitTime: cfg.exitTime,
        duration: 0.14,
        fixedDuration: true,
        offset: 0,
        interruptionSource: 'None',
        canTransitionToSelf: false,
        conditions: [],
      },
      // Manual early cancel back to Idle (e.g. player stunned / whistle blown)
      {
        fromState: stateName,
        toState: 'Idle',
        hasExitTime: false,
        exitTime: 0,
        duration: 0.1,
        fixedDuration: true,
        offset: 0,
        interruptionSource: 'Source',
        canTransitionToSelf: false,
        conditions: [{ parameter: 'CancelToIdle', mode: 'If', threshold: 0 }],
      },
    ];

    // Live NBA combo chains: allow dribbling moves to cancel directly into Jump Shots, Layups, or Dunks
    if (clip.category === 'dribble') {
      for (const finisher of offenseFinisherStates) {
        const finCfg = CATEGORY_TRIGGER_MAP[finisher.clip.category];
        stateTransitions.push({
          fromState: stateName,
          toState: finisher.stateName,
          hasExitTime: false,
          exitTime: 0,
          duration: 0.09,
          fixedDuration: true,
          offset: 0,
          interruptionSource: 'Source',
          canTransitionToSelf: false,
          conditions: [
            { parameter: finCfg.trigger, mode: 'If', threshold: 0 },
            { parameter: 'MoveIndex', mode: 'Equals', threshold: finisher.moveIndex },
            { parameter: 'HasBall', mode: 'If', threshold: 0 },
          ],
        });
      }
    }

    states.push({
      name: stateName,
      clipId: clip.id,
      motionClipName: stateName,
      category: clip.category,
      tag: cfg.tag,
      speed: 1.0,
      footIK: true,
      writeDefaultValues: true,
      mirror: false,
      position: [posX, posY],
      transitions: stateTransitions,
    });

    // AnyState -> Clip State transition driven by Category Trigger + MoveIndex + Ball Possession
    const entryConditions: UnityTransitionCondition[] = [
      { parameter: cfg.trigger, mode: 'If', threshold: 0 },
      { parameter: 'MoveIndex', mode: 'Equals', threshold: moveIndex },
      {
        parameter: 'HasBall',
        mode: cfg.requiresBall ? 'If' : 'IfNot',
        threshold: 0,
      },
    ];

    anyStateTransitions.push({
      fromState: 'AnyState',
      toState: stateName,
      hasExitTime: false,
      exitTime: 0,
      duration: cfg.blendSec,
      fixedDuration: true,
      offset: 0,
      interruptionSource: 'Source',
      canTransitionToSelf: false,
      conditions: entryConditions,
    });

    dragAndDropSlots.push({
      stateName,
      expectedClipName: stateName,
      category: clip.category,
      triggerParameter: cfg.trigger,
      moveIndex,
      requiresBall: cfg.requiresBall,
      recommendedBlendSec: cfg.blendSec,
    });
  }

  return {
    $schema: 'https://courtrig.dev/schemas/unity-animator-controller-v1.json',
    schemaVersion: '1.0.0',
    generator: 'CourtRig Unity Animator Controller Template Generator',
    controllerName,
    targetAssetPath: `Assets/CourtRig/Animations/${controllerName}.controller`,
    unityCompatibility: ['Unity 2021.3 LTS', 'Unity 2022.3 LTS', 'Unity 6 (6000.x)'],
    recommendedImportSettings: {
      animationType: 'Humanoid',
      animationCompression: 'Off',
      resampleCurves: false,
      motionNodeName: 'Root',
      keepOriginalPositionY: true,
      keepOriginalPositionXZ: true,
      heightFromFeet: false,
      footIKOnStates: true,
    },
    parameters,
    layers: [
      {
        name: 'Base Layer',
        defaultWeight: 1.0,
        iKPass: true,
        blendingMode: 'Override',
        defaultState: 'Idle',
        entryPosition: [40, 120],
        anyStatePosition: [40, 20],
        exitPosition: [40, 220],
        states,
        anyStateTransitions,
      },
    ],
    dragAndDropSlots,
  };
}

/**
 * Serializes the Unity Animator Controller JSON schema to formatted JSON for export.
 */
export function generateUnityAnimatorControllerJSON(
  clips: AnimationClipSpec[],
  tuning: TuningOptions,
  controllerName = 'CourtRig_Basketball_Controller',
): string {
  const schema = buildUnityAnimatorControllerTemplate(clips, tuning, controllerName);
  return JSON.stringify(schema, null, 2);
}

/**
 * Generates Assets/CourtRig/Editor/CourtRigControllerTemplateBuilder.cs
 * Reads CourtRig_AnimatorController_Template.controller.json via Unity's built-in JsonUtility
 * and builds a real Unity .controller asset with all parameters, states, AnyState entries,
 * dribble combo chains, and auto-matched clip slots (ready for drag-and-drop overrides).
 */
export function generateUnityControllerTemplateBuilderCS(): string {
  return `// =============================================================================
// CourtRig — Unity Animator Controller JSON Template Importer
// Place in: Assets/CourtRig/Editor/CourtRigControllerTemplateBuilder.cs
//
// Menu: Tools -> CourtRig -> 4. Build Animator Controller From JSON Template
// Reads Assets/CourtRig/Data/CourtRig_AnimatorController_Template.controller.json,
// creates a real .controller asset with all parameters, states, AnyState entries,
// and dribble-to-shot/dunk combo transitions, then auto-binds any exported clips
// found in Assets/CourtRig/ (or leaves slots ready for drag-and-drop!).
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
    public static class CourtRigControllerTemplateBuilder
    {
        private const string TemplateJsonPath = "Assets/CourtRig/Data/CourtRig_AnimatorController_Template.controller.json";

        [Serializable]
        private class ParamJson
        {
            public string name;
            public string type;
            public float defaultFloat;
            public int defaultInt;
            public bool defaultBool;
        }

        [Serializable]
        private class ConditionJson
        {
            public string parameter;
            public string mode;
            public float threshold;
        }

        [Serializable]
        private class TransitionJson
        {
            public string fromState;
            public string toState;
            public bool hasExitTime;
            public float exitTime;
            public float duration;
            public bool fixedDuration;
            public float offset;
            public bool canTransitionToSelf;
            public ConditionJson[] conditions;
        }

        [Serializable]
        private class StateJson
        {
            public string name;
            public string motionClipName;
            public string tag;
            public float speed;
            public bool footIK;
            public bool writeDefaultValues;
            public bool mirror;
            public float[] position;
            public TransitionJson[] transitions;
        }

        [Serializable]
        private class LayerJson
        {
            public string name;
            public float defaultWeight;
            public bool iKPass;
            public string defaultState;
            public StateJson[] states;
            public TransitionJson[] anyStateTransitions;
        }

        [Serializable]
        private class ControllerTemplateJson
        {
            public string controllerName;
            public string targetAssetPath;
            public ParamJson[] parameters;
            public LayerJson[] layers;
        }

        [MenuItem("Tools/CourtRig/4. Build Animator Controller From JSON Template")]
        public static void BuildFromTemplateJson()
        {
            if (!File.Exists(TemplateJsonPath))
            {
                EditorUtility.DisplayDialog(
                    "Template JSON Not Found",
                    $"Could not find {TemplateJsonPath}. Copy Assets/CourtRig into your Unity project first.",
                    "OK");
                return;
            }

            var template = JsonUtility.FromJson<ControllerTemplateJson>(File.ReadAllText(TemplateJsonPath));
            if (template == null || template.layers == null || template.layers.Length == 0)
            {
                Debug.LogError("[CourtRig] Failed to parse Animator Controller JSON template.");
                return;
            }

            string outPath = string.IsNullOrEmpty(template.targetAssetPath)
                ? "Assets/CourtRig/Animations/CourtRig_Template_Controller.controller"
                : template.targetAssetPath;

            string dir = Path.GetDirectoryName(outPath)?.Replace('\\\\', '/');
            if (!string.IsNullOrEmpty(dir) && !AssetDatabase.IsValidFolder(dir))
            {
                EnsureFolder(dir);
            }

            if (File.Exists(outPath))
            {
                AssetDatabase.DeleteAsset(outPath);
            }

            var controller = AnimatorController.CreateAnimatorControllerAtPath(outPath);

            // 1. Create all Animator parameters
            if (template.parameters != null)
            {
                foreach (var p in template.parameters)
                {
                    var paramType = ParseParamType(p.type);
                    controller.AddParameter(new AnimatorControllerParameter
                    {
                        name = p.name,
                        type = paramType,
                        defaultFloat = p.defaultFloat,
                        defaultInt = p.defaultInt,
                        defaultBool = p.defaultBool,
                    });
                }
            }

            // Index all AnimationClips in project so matching clips auto-bind into slots
            var clipLookup = IndexProjectAnimationClips();
            int autoBoundCount = 0;

            // 2. Build Base Layer states and transitions
            var layerData = template.layers[0];
            var layer = controller.layers[0];
            layer.name = string.IsNullOrEmpty(layerData.name) ? "Base Layer" : layerData.name;
            layer.iKPass = layerData.iKPass;
            controller.layers = new[] { layer };

            var sm = controller.layers[0].stateMachine;
            var stateMap = new Dictionary<string, AnimatorState>();

            if (layerData.states != null)
            {
                foreach (var s in layerData.states)
                {
                    Vector3 pos = (s.position != null && s.position.Length >= 2)
                        ? new Vector3(s.position[0], s.position[1], 0f)
                        : Vector3.zero;

                    var st = sm.AddState(s.name, pos);
                    st.tag = s.tag ?? string.Empty;
                    st.speed = s.speed > 0f ? s.speed : 1f;
                    st.iKOnFeet = s.footIK;
                    st.writeDefaultValues = s.writeDefaultValues;
                    st.mirror = s.mirror;

                    if (!string.IsNullOrEmpty(s.motionClipName) && clipLookup.TryGetValue(s.motionClipName, out var foundClip))
                    {
                        st.motion = foundClip;
                        autoBoundCount++;
                    }

                    stateMap[s.name] = st;
                    if (s.name == layerData.defaultState)
                    {
                        sm.defaultState = st;
                    }
                }

                // Wire per-state transitions (exit recovery + dribble combo chains)
                foreach (var s in layerData.states)
                {
                    if (s.transitions == null || !stateMap.TryGetValue(s.name, out var fromSt)) continue;
                    foreach (var t in s.transitions)
                    {
                        if (!stateMap.TryGetValue(t.toState, out var toSt)) continue;
                        var tr = fromSt.AddTransition(toSt);
                        ApplyTransitionSettings(tr, t);
                    }
                }
            }

            // Wire AnyState transitions
            if (layerData.anyStateTransitions != null)
            {
                foreach (var t in layerData.anyStateTransitions)
                {
                    if (!stateMap.TryGetValue(t.toState, out var toSt)) continue;
                    var tr = sm.AddAnyStateTransition(toSt);
                    ApplyTransitionSettings(tr, t);
                }
            }

            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
            Selection.activeObject = controller;

            Debug.Log($"[CourtRig] Built AnimatorController from JSON template at {outPath} ({stateMap.Count} states, {autoBoundCount} clips auto-bound).");
            EditorUtility.DisplayDialog(
                "Animator Controller Built!",
                $"Created: {outPath}\\nStates: {stateMap.Count} (with pre-configured AnyState, Exit, & Dribble Combo transitions)\\nAuto-bound clips: {autoBoundCount}\\n\\nDrag and drop any additional exported clips onto states in the Animator window.",
                "Done");
        }

        private static void ApplyTransitionSettings(AnimatorStateTransition tr, TransitionJson t)
        {
            tr.hasExitTime = t.hasExitTime;
            tr.exitTime = t.exitTime;
            tr.duration = t.duration;
            tr.hasFixedDuration = t.fixedDuration;
            tr.offset = t.offset;
            tr.canTransitionToSelf = t.canTransitionToSelf;

            if (t.conditions != null)
            {
                foreach (var c in t.conditions)
                {
                    tr.AddCondition(ParseConditionMode(c.mode), c.threshold, c.parameter);
                }
            }
        }

        private static AnimatorControllerParameterType ParseParamType(string type)
        {
            switch (type)
            {
                case "Float": return AnimatorControllerParameterType.Float;
                case "Int": return AnimatorControllerParameterType.Int;
                case "Bool": return AnimatorControllerParameterType.Bool;
                default: return AnimatorControllerParameterType.Trigger;
            }
        }

        private static AnimatorConditionMode ParseConditionMode(string mode)
        {
            switch (mode)
            {
                case "IfNot": return AnimatorConditionMode.IfNot;
                case "Greater": return AnimatorConditionMode.Greater;
                case "Less": return AnimatorConditionMode.Less;
                case "Equals": return AnimatorConditionMode.Equals;
                case "NotEqual": return AnimatorConditionMode.NotEqual;
                default: return AnimatorConditionMode.If;
            }
        }

        private static Dictionary<string, AnimationClip> IndexProjectAnimationClips()
        {
            var lookup = new Dictionary<string, AnimationClip>(StringComparer.OrdinalIgnoreCase);
            string[] guids = AssetDatabase.FindAssets("t:AnimationClip");
            foreach (string guid in guids)
            {
                string path = AssetDatabase.GUIDToAssetPath(guid);
                var assets = AssetDatabase.LoadAllAssetsAtPath(path);
                foreach (var obj in assets)
                {
                    if (obj is AnimationClip ac && !ac.name.StartsWith("__preview__") && !lookup.ContainsKey(ac.name))
                    {
                        lookup[ac.name] = ac;
                    }
                }
            }
            return lookup;
        }

        private static void EnsureFolder(string assetFolder)
        {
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
    }
}
#endif
`;
}
