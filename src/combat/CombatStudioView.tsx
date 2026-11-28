import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Camera,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Download,
  Flame,
  Info,
  Keyboard,
  Layers,
  Lock,
  Music,
  Orbit,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Star,
  Swords,
  Trash2,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { triggerFileDownload } from '../animation/exporters';
import {
  COMBAT_CATEGORIES,
  COMBAT_CHAIN_PRESETS,
  COMBAT_CLIPS,
  getCombatCategoryDef,
  getCombatClipsByCategory,
} from './combatClips';
import { CombatExportModal } from './CombatExportModal';
import { buildShonenCombatZip, buildShonenPoseZip } from './combatExporter';
import {
  CombatCameraPresetId,
  CombatCategoryId,
  CombatChainPreset,
  CombatClipSpec,
  CombatSolvedTrack,
  CombatTuningOptions,
  CombatViewportOptions,
} from './combatRigSpec';
import { auditAllCombatClips, solveCombatClipTrack } from './combatSolver';
import { CombatLiveTelemetry, CombatViewport3D } from './CombatViewport3D';
import {
  combatAudioEngine,
  CombatSfxConfig,
  DEFAULT_COMBAT_SFX_CONFIG,
} from './combatAudioEngine';
import { CombatAudioPanel } from './CombatAudioPanel';
import {
  generateCoherentRandomCombo,
  RANDOMIZER_WEAPON_CLASSES,
  RandomizedComboResult,
  RandomizerWeaponClass,
} from './comboRandomizer';
import {
  COMBAT_POSE_CATEGORIES,
  COMBAT_POSE_LIBRARY,
  CombatPoseCategoryId,
  CombatPoseSpec,
  SavedCustomPose,
  solveCombatPoseTrack,
} from './combatPoses';

type StudioDockTab = 'combos' | 'playbook' | 'poses' | 'builder' | 'audio' | 'dojo';
type ComboShelfFilter = 'featured' | 'pistols' | 'bow' | 'sword' | 'h2h' | 'all';
type PlaybookRoleFilter = 'all' | 'rush' | 'heavy' | 'finisher' | 'favorites';

interface SavedCustomCombo {
  id: string;
  name: string;
  clipIds: string[];
}

function loadJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveJsonStorage<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

const SPEED_PRESETS: Array<{ value: number; label: string }> = [
  { value: 0.35, label: '0.35x' },
  { value: 0.5, label: '0.5x' },
  { value: 0.75, label: '0.75x' },
  { value: 1.0, label: '1x' },
];

const CAMERA_OPTIONS: Array<{ id: CombatCameraPresetId; label: string; keyHint: string }> = [
  { id: 'broadcast', label: 'Hero 3/4', keyHint: '1' },
  { id: 'side', label: 'Side View', keyHint: '2' },
  { id: 'overShoulder', label: 'Over Shoulder', keyHint: '3' },
  { id: 'front', label: 'Front', keyHint: '4' },
  { id: 'topReach', label: 'Top View', keyHint: '5' },
];

const SHORTCUT_LIST: Array<{ keys: string; desc: string }> = [
  { keys: 'Space', desc: 'Play or pause combo' },
  { keys: '← / →', desc: 'Step 1 frame (Shift: 5 frames)' },
  { keys: 'C / X', desc: 'Jump to Hit / Next-Move frame' },
  { keys: '1 – 5', desc: 'Switch camera angle' },
  { keys: 'R', desc: 'Randomize combo for selected weapon' },
  { keys: 'K', desc: 'Toggle Katana sword in hand' },
  { keys: 'B', desc: 'Toggle Quincy Reishi Spirit Bow' },
  { keys: 'G', desc: 'Toggle Dual Spirit Pistols' },
  { keys: 'M', desc: 'Mute or unmute sound effects' },
  { keys: 'O', desc: 'Spin camera around fighter' },
  { keys: 'H', desc: 'Hide or show bottom menu' },
];

function getAccentStyles(accent: CombatChainPreset['accent'], active: boolean) {
  switch (accent) {
    case 'cyan':
      return {
        card: active
          ? 'border-cyan-400 bg-cyan-950/55 shadow-lg shadow-cyan-500/15'
          : 'border-[#25283B] bg-[#161724] hover:border-cyan-400/60 hover:bg-[#1A1C2C]',
        kicker: 'text-cyan-300',
        dot: 'bg-cyan-400',
        activeBtn: 'bg-cyan-400 text-slate-950',
      };
    case 'crimson':
      return {
        card: active
          ? 'border-rose-400 bg-rose-950/55 shadow-lg shadow-rose-500/15'
          : 'border-[#25283B] bg-[#161724] hover:border-rose-400/60 hover:bg-[#1A1C2C]',
        kicker: 'text-rose-300',
        dot: 'bg-rose-500',
        activeBtn: 'bg-rose-500 text-white',
      };
    case 'violet':
      return {
        card: active
          ? 'border-violet-400 bg-violet-950/55 shadow-lg shadow-violet-500/15'
          : 'border-[#25283B] bg-[#161724] hover:border-violet-400/60 hover:bg-[#1A1C2C]',
        kicker: 'text-violet-300',
        dot: 'bg-violet-400',
        activeBtn: 'bg-violet-400 text-slate-950',
      };
    case 'emerald':
      return {
        card: active
          ? 'border-emerald-400 bg-emerald-950/50 shadow-lg shadow-emerald-500/15'
          : 'border-[#25283B] bg-[#161724] hover:border-emerald-400/60 hover:bg-[#1A1C2C]',
        kicker: 'text-emerald-300',
        dot: 'bg-emerald-400',
        activeBtn: 'bg-emerald-400 text-slate-950',
      };
    case 'amber':
    default:
      return {
        card: active
          ? 'border-amber-400 bg-amber-950/50 shadow-lg shadow-amber-500/15'
          : 'border-[#25283B] bg-[#161724] hover:border-amber-400/60 hover:bg-[#1A1C2C]',
        kicker: 'text-amber-300',
        dot: 'bg-amber-400',
        activeBtn: 'bg-amber-400 text-slate-950',
      };
  }
}

function getFriendlyPhaseLabel(raw: CombatLiveTelemetry['phaseLabel']): {
  label: string;
  cls: string;
} {
  if (raw === 'CONTACT') return { label: 'IMPACT!', cls: 'text-rose-400' };
  if (raw === 'CANCEL WINDOW') return { label: 'Chain Ready', cls: 'text-amber-300' };
  if (raw === 'RECOVERY') return { label: 'Finish & Reset', cls: 'text-emerald-300' };
  return { label: 'Wind-Up', cls: 'text-cyan-300' };
}

interface CombatStudioViewProps {
  /** Shared top-level mode switcher component rendered inside Zone 1 of the header */
  modeSwitcher: React.ReactNode;
}

export const CombatStudioView: React.FC<CombatStudioViewProps> = ({ modeSwitcher }) => {
  const [categoryFilter, setCategoryFilter] = useState<CombatCategoryId>('all');
  const [activeClipId, setActiveClipId] = useState<string>('gun_a01');
  const [activeChainId, setActiveChainId] = useState<string | null>('chain_gunslinger_acro');
  const [comboShelfFilter, setComboShelfFilter] = useState<ComboShelfFilter>('pistols');
  const [customComboIds, setCustomComboIds] = useState<string[]>([
    'gun_a01',
    'gun_a02',
    'gun_a03',
    'gun_a04',
  ]);
  const [playingCustomCombo, setPlayingCustomCombo] = useState(false);
  const [randomizerClass, setRandomizerClass] = useState<RandomizerWeaponClass>('pistols');
  const [randomizerLength, setRandomizerLength] = useState<4 | 5>(5);
  const [randomComboMeta, setRandomComboMeta] = useState<RandomizedComboResult | null>(null);
  const [activePoseId, setActivePoseId] = useState<string | null>(null);
  const [poseCategoryFilter, setPoseCategoryFilter] = useState<CombatPoseCategoryId>('all');
  const [savedCustomPoses, setSavedCustomPoses] = useState<SavedCustomPose[]>(() =>
    loadJsonStorage<SavedCustomPose[]>('courtrig_combat_saved_poses', []),
  );

  const [activeTrackIndex, setActiveTrackIndex] = useState(0);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [playbackSpeed, setPlaybackSpeed] = useState(0.75);

  const [tuning, setTuning] = useState<CombatTuningOptions>({
    attackSpeed: 1.0,
    impactHoldFrames: 2,
    anticipationCoil: 1.0,
    mirror: false,
  });

  const [viewportOptions, setViewportOptions] = useState<CombatViewportOptions>({
    showBones: false,
    xrayBones: false,
    showTrail: true,
    showDummy: true,
    showReachRings: false,
    showSword: false,
    showBow: false,
    showPistols: true,
    showSwordIKHandle: false,
    swordLocked: false,
    cameraShake: true,
    hitstop: true,
    autoOrbit: false,
  });

  const [sfxConfig, setSfxConfig] = useState<CombatSfxConfig>(() => ({
    ...DEFAULT_COMBAT_SFX_CONFIG,
    ...loadJsonStorage<Partial<CombatSfxConfig>>('courtrig_combat_sfx_config', {}),
  }));

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<PlaybookRoleFilter>('all');
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() =>
    loadJsonStorage<string[]>('courtrig_combat_favorites', [
      'gun_05',
      'gun_v05',
      'quincy_05',
      'quincy_v05',
      'warp_h2h_05',
      'warp_swd_05',
      'warp_h2h_v05',
      'warp_swd_v05',
      'lotus_h2h_05',
      'cyclone_swd_05',
      'aura_swd_05',
      'aura_h2h_05',
      'crimson_swd_05',
      'thunder_h2h_05',
    ]),
  );
  const [savedCombos, setSavedCombos] = useState<SavedCustomCombo[]>(() =>
    loadJsonStorage<SavedCustomCombo[]>('courtrig_combat_saved_combos', []),
  );
  const [builderPaletteCat, setBuilderPaletteCat] = useState<CombatCategoryId>('all');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [showProStats, setShowProStats] = useState(false);

  const [comboHud, setComboHud] = useState<{
    hits: number;
    tag: string;
    isFinisher: boolean;
    visible: boolean;
  }>({ hits: 0, tag: '', isFinisher: false, visible: false });
  const comboResetTimerRef = useRef<number | null>(null);

  const [cameraPreset, setCameraPreset] = useState<CombatCameraPresetId>('broadcast');
  const [cameraResetNonce, setCameraResetNonce] = useState(0);
  const [dockTab, setDockTab] = useState<StudioDockTab>('combos');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<CombatLiveTelemetry>({
    activeTrackIndex: 0,
    clipName: 'AuraSword_01_FlashSheatheTwinCut',
    currentFrame: 0,
    totalFrames: 48,
    strikingLimb: 'RH',
    forwardReachM: 0.85,
    limbVelocityMps: 0,
    phaseLabel: 'ANTICIPATION',
    isContact: false,
  });

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const solvedTrackMap = useMemo(() => {
    const map = new Map<string, CombatSolvedTrack>();
    for (const clip of COMBAT_CLIPS) {
      map.set(clip.id, solveCombatClipTrack(clip, COMBAT_CLIPS, tuning));
    }
    return map;
  }, [tuning]);

  const auditMap = useMemo(() => {
    const results = auditAllCombatClips(COMBAT_CLIPS, tuning);
    return new Map(results.map((r) => [r.clipId, r]));
  }, [tuning]);

  const clipMap = useMemo(() => new Map(COMBAT_CLIPS.map((c) => [c.id, c])), []);

  const allPoseSpecs = useMemo<CombatPoseSpec[]>(() => {
    const customSpecs: CombatPoseSpec[] = savedCustomPoses.map((sp) => ({
      id: sp.id,
      name: sp.name,
      shortName: sp.name,
      category: 'custom',
      categoryLabel: 'My Captures',
      weaponMode: sp.weaponMode,
      tagline: sp.tagline,
      sourceClipId: sp.sourceClipId,
      sourceFrame: sp.sourceFrame,
    }));
    return [...customSpecs, ...COMBAT_POSE_LIBRARY];
  }, [savedCustomPoses]);

  const activePoseSpec = useMemo(
    () => (activePoseId ? allPoseSpecs.find((p) => p.id === activePoseId) ?? null : null),
    [activePoseId, allPoseSpecs],
  );

  const activePoseTrack = useMemo(
    () =>
      activePoseSpec
        ? solveCombatPoseTrack(activePoseSpec, COMBAT_CLIPS, solvedTrackMap, tuning)
        : null,
    [activePoseSpec, solvedTrackMap, tuning],
  );

  const visiblePoseSpecs = useMemo(() => {
    if (poseCategoryFilter === 'all') return allPoseSpecs;
    return allPoseSpecs.filter((p) => p.category === poseCategoryFilter);
  }, [allPoseSpecs, poseCategoryFilter]);

  const activeSequenceClipIds = useMemo<string[]>(() => {
    if (playingCustomCombo && customComboIds.length > 0) {
      return customComboIds;
    }
    if (activeChainId) {
      const preset = COMBAT_CHAIN_PRESETS.find((p) => p.id === activeChainId);
      if (preset) return preset.clipIds;
    }
    return [activeClipId];
  }, [playingCustomCombo, customComboIds, activeChainId, activeClipId]);

  const activeTracks = useMemo<CombatSolvedTrack[]>(() => {
    if (activePoseTrack) {
      return [activePoseTrack];
    }
    return activeSequenceClipIds
      .map((id) => solvedTrackMap.get(id))
      .filter((t): t is CombatSolvedTrack => Boolean(t));
  }, [activePoseTrack, activeSequenceClipIds, solvedTrackMap]);

  const safeTrackIndex = Math.max(0, Math.min(activeTracks.length - 1, activeTrackIndex));
  const currentTrack = activeTracks[safeTrackIndex] ?? solvedTrackMap.get('aura_swd_01')!;
  const currentClip = currentTrack.clip;
  const currentAudit = auditMap.get(currentClip.id);

  const visibleComboPresets = useMemo(() => {
    if (comboShelfFilter === 'featured') {
      return COMBAT_CHAIN_PRESETS.filter((p) => p.featured);
    }
    if (comboShelfFilter === 'pistols') {
      return COMBAT_CHAIN_PRESETS.filter((p) => p.styleType === 'pistols');
    }
    if (comboShelfFilter === 'bow') {
      return COMBAT_CHAIN_PRESETS.filter((p) => p.styleType === 'bow');
    }
    if (comboShelfFilter === 'sword') {
      return COMBAT_CHAIN_PRESETS.filter((p) => p.styleType === 'sword');
    }
    if (comboShelfFilter === 'h2h') {
      return COMBAT_CHAIN_PRESETS.filter((p) => p.styleType === 'h2h');
    }
    return COMBAT_CHAIN_PRESETS;
  }, [comboShelfFilter]);

  const visibleCategoryClips = useMemo(
    () => getCombatClipsByCategory(categoryFilter),
    [categoryFilter],
  );

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const filteredPlaybookClips = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visibleCategoryClips.filter((clip) => {
      if (roleFilter === 'favorites' && !favoriteSet.has(clip.id)) return false;
      if (roleFilter === 'rush' && clip.unityRole !== 'rush') return false;
      if (
        roleFilter === 'heavy' &&
        clip.unityRole !== 'smash' &&
        clip.unityRole !== 'launcher' &&
        clip.unityRole !== 'airSmash' &&
        clip.unityRole !== 'dashAttack'
      ) {
        return false;
      }
      if (roleFilter === 'finisher' && clip.unityRole !== 'finisher') return false;
      if (!q) return true;
      return (
        clip.title.toLowerCase().includes(q) ||
        clip.shortTitle.toLowerCase().includes(q) ||
        clip.categoryLabel.toLowerCase().includes(q) ||
        clip.styleGroup.toLowerCase().includes(q)
      );
    });
  }, [visibleCategoryClips, roleFilter, favoriteSet, searchQuery]);

  const customComboClips = useMemo(
    () =>
      customComboIds
        .map((id) => clipMap.get(id))
        .filter((c): c is CombatClipSpec => Boolean(c)),
    [customComboIds, clipMap],
  );

  const customComboSummary = useMemo(() => {
    if (customComboIds.length === 0) return { totalFrames: 0, totalHits: 0, seconds: 0 };
    let frames = 0;
    let hits = 0;
    customComboIds.forEach((id, idx) => {
      const tr = solvedTrackMap.get(id);
      if (!tr) return;
      const isLast = idx === customComboIds.length - 1;
      frames += isLast ? tr.effectiveTotalFrames : tr.effectiveCancel;
      hits += Math.max(1, tr.effectiveContacts.length);
    });
    return {
      totalFrames: frames,
      totalHits: hits,
      seconds: frames / (60 * Math.max(0.25, tuning.attackSpeed)),
    };
  }, [customComboIds, solvedTrackMap, tuning.attackSpeed]);

  const builderPaletteClips = useMemo(() => {
    const base =
      builderPaletteCat === 'all' ? COMBAT_CLIPS : getCombatClipsByCategory(builderPaletteCat);
    return base.filter((c) => !c.isLoop);
  }, [builderPaletteCat]);

  const toggleFavorite = useCallback((clipId: string) => {
    setFavoriteIds((prev) => {
      const next = prev.includes(clipId)
        ? prev.filter((id) => id !== clipId)
        : [clipId, ...prev];
      saveJsonStorage('courtrig_combat_favorites', next);
      return next;
    });
  }, []);

  const moveCustomComboItem = useCallback((idx: number, delta: -1 | 1) => {
    setCustomComboIds((prev) => {
      const target = idx + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }, []);

  const handleSaveCustomCombo = useCallback(() => {
    if (customComboIds.length === 0) return;
    const firstClip = clipMap.get(customComboIds[0]);
    const label = `${firstClip?.shortTitle ?? 'Custom'} ×${customComboIds.length}`;
    const entry: SavedCustomCombo = {
      id: `slot-${Date.now()}`,
      name: label,
      clipIds: [...customComboIds],
    };
    setSavedCombos((prev) => {
      const next = [entry, ...prev].slice(0, 8);
      saveJsonStorage('courtrig_combat_saved_combos', next);
      return next;
    });
    showToast(`Saved "${label}" to your custom combo slots.`);
  }, [customComboIds, clipMap, showToast]);

  const handleDeleteSavedCombo = useCallback((slotId: string) => {
    setSavedCombos((prev) => {
      const next = prev.filter((s) => s.id !== slotId);
      saveJsonStorage('courtrig_combat_saved_combos', next);
      return next;
    });
  }, []);

  const handleRandomizeCombo = useCallback(
    (overrideClass?: RandomizerWeaponClass, overrideLength?: 4 | 5) => {
      const targetClass = overrideClass ?? randomizerClass;
      const targetLen = overrideLength ?? randomizerLength;
      if (overrideClass) setRandomizerClass(overrideClass);
      const res = generateCoherentRandomCombo(COMBAT_CLIPS, targetClass, targetLen, customComboIds);
      if (!res) return;

      setActivePoseId(null);
      setCustomComboIds(res.clipIds);
      setRandomComboMeta(res);
      setActiveChainId(null);
      setPlayingCustomCombo(true);
      setActiveTrackIndex(0);
      setCurrentFrame(0);
      setIsPlaying(true);
      setViewportOptions((prev) => ({
        ...prev,
        showPistols: targetClass === 'pistols',
        showBow: targetClass === 'bow',
        showSword: targetClass === 'sword',
        swordLocked: false,
      }));
      const classLabel =
        RANDOMIZER_WEAPON_CLASSES.find((w) => w.id === targetClass)?.label ?? targetClass;
      const flowText = res.clips
        .map((c) => c.shortTitle.replace(/^★\s*/, '').replace(/^[^·]+·\s*/, ''))
        .join(' → ');
      showToast(`${res.title} (${classLabel} · ${res.routeLabel}): ${flowText}`);
    },
    [randomizerClass, randomizerLength, customComboIds, showToast],
  );

  const selectPose = useCallback(
    (poseId: string) => {
      const pose = allPoseSpecs.find((p) => p.id === poseId);
      if (!pose) return;
      setActivePoseId(poseId);
      setPlayingCustomCombo(false);
      setRandomComboMeta(null);
      setActiveChainId(null);
      setActiveTrackIndex(0);
      setCurrentFrame(0);
      setIsPlaying(Boolean(pose.customClip));
      setViewportOptions((prev) => ({
        ...prev,
        showPistols: pose.weaponMode === 'dualPistols',
        showBow: pose.weaponMode === 'reishiBow',
        showSword: pose.weaponMode === 'katana',
        swordLocked: false,
      }));
    },
    [allPoseSpecs],
  );

  const handleCaptureCurrentFramePose = useCallback(() => {
    if (activePoseSpec) {
      showToast('Play or pause any combat move first to capture a new frame as a pose.');
      return;
    }
    const frameInt = Math.max(0, Math.min(currentTrack.effectiveTotalFrames, Math.round(currentFrame)));
    const weaponMode: SavedCustomPose['weaponMode'] = viewportOptions.showPistols
      ? 'dualPistols'
      : viewportOptions.showBow
        ? 'reishiBow'
        : viewportOptions.showSword
          ? 'katana'
          : 'unarmed';
    const cleanTitle = currentClip.shortTitle.replace(/^★\s*/, '').replace(/^[^·]+·\s*/, '');
    const entry: SavedCustomPose = {
      id: `pose_cap_${Date.now()}`,
      name: `${cleanTitle} (f${frameInt})`,
      sourceClipId: currentClip.id,
      sourceFrame: frameInt,
      weaponMode,
      tagline: `Captured from ${currentClip.title.replace(/^★\s*/, '')} at frame ${frameInt}.`,
    };
    setSavedCustomPoses((prev) => {
      const next = [entry, ...prev].slice(0, 16);
      saveJsonStorage('courtrig_combat_saved_poses', next);
      return next;
    });
    setPoseCategoryFilter('custom');
    setDockTab('poses');
    showToast(`Saved pose "${entry.name}" to your Pose Library!`);
  }, [activePoseSpec, currentClip, currentFrame, currentTrack.effectiveTotalFrames, viewportOptions, showToast]);

  const handleDeleteCustomPose = useCallback(
    (poseId: string) => {
      setSavedCustomPoses((prev) => {
        const next = prev.filter((p) => p.id !== poseId);
        saveJsonStorage('courtrig_combat_saved_poses', next);
        return next;
      });
      if (activePoseId === poseId) {
        setActivePoseId(null);
      }
    },
    [activePoseId],
  );

  const handleExportPosePack = useCallback(
    (posesToExport: CombatPoseSpec[], label: string, slug: string) => {
      if (posesToExport.length === 0) return;
      const tracks = posesToExport.map((p) =>
        solveCombatPoseTrack(p, COMBAT_CLIPS, solvedTrackMap, tuning),
      );
      const stanceTag = tuning.mirror ? 'Southpaw' : 'Orthodox';
      const zip = buildShonenPoseZip(tracks, tuning, label, slug);
      const filename = `CourtRig_ShonenPoses_${slug}_${stanceTag}_60fps.zip`;
      triggerFileDownload(zip, filename, 'application/zip');
      showToast(`Downloaded ${filename} (${tracks.length} pose${tracks.length === 1 ? '' : 's'} ready for Blender & Unity).`);
    },
    [solvedTrackMap, tuning, showToast],
  );

  const handleImpactHit = useCallback(
    (info: { isHeavy: boolean; isKatana: boolean; isFinisher: boolean }) => {
      setComboHud((prev) => ({
        hits: prev.visible ? prev.hits + 1 : 1,
        tag: info.isFinisher
          ? info.isKatana
            ? 'FINAL SLASH'
            : 'FINISHER'
          : info.isHeavy
            ? info.isKatana
              ? 'HEAVY SLASH'
              : 'HEAVY SMASH'
            : info.isKatana
              ? 'BLADE HIT'
              : 'COMBO HIT',
        isFinisher: info.isFinisher,
        visible: true,
      }));
      if (comboResetTimerRef.current !== null) {
        window.clearTimeout(comboResetTimerRef.current);
      }
      comboResetTimerRef.current = window.setTimeout(() => {
        setComboHud((prev) => ({ ...prev, visible: false, hits: 0 }));
      }, 2400);
    },
    [],
  );

  useEffect(() => {
    saveJsonStorage('courtrig_combat_sfx_config', sfxConfig);
  }, [sfxConfig]);

  useEffect(() => {
    return () => {
      if (comboResetTimerRef.current !== null) {
        window.clearTimeout(comboResetTimerRef.current);
      }
    };
  }, []);

  const selectSingleClip = useCallback((clipId: string) => {
    setActivePoseId(null);
    setPlayingCustomCombo(false);
    setRandomComboMeta(null);
    setActiveChainId(null);
    setActiveClipId(clipId);
    setActiveTrackIndex(0);
    setCurrentFrame(0);
    setIsPlaying(true);
  }, []);

  const selectChainPreset = useCallback((presetId: string) => {
    setActivePoseId(null);
    setPlayingCustomCombo(false);
    setRandomComboMeta(null);
    setActiveChainId(presetId);
    setActiveTrackIndex(0);
    setCurrentFrame(0);
    setIsPlaying(true);
  }, []);

  const startCustomComboPreview = useCallback(() => {
    if (customComboIds.length === 0) return;
    setActivePoseId(null);
    setActiveChainId(null);
    setPlayingCustomCombo(true);
    setActiveTrackIndex(0);
    setCurrentFrame(0);
    setIsPlaying(true);
  }, [customComboIds.length]);

  const handleScrubFrame = useCallback((frame: number) => {
    setIsPlaying(false);
    setCurrentFrame(frame);
  }, []);

  const handleStepFrame = useCallback(
    (delta: number) => {
      const total = currentTrack.effectiveTotalFrames;
      const next = (Math.round(currentFrame) + delta + total + 1) % (total + 1);
      setIsPlaying(false);
      setCurrentFrame(next);
    },
    [currentFrame, currentTrack.effectiveTotalFrames],
  );

  const handleFrameAdvance = useCallback(
    (trackIdx: number, frame: number, live: CombatLiveTelemetry) => {
      setActiveTrackIndex(trackIdx);
      setCurrentFrame(frame);
      setTelemetry(live);
    },
    [],
  );

  const handleCategoryQuickExport = useCallback(
    (catId: CombatCategoryId) => {
      const clips = getCombatClipsByCategory(catId);
      const cat = getCombatCategoryDef(catId);
      const stanceTag = tuning.mirror ? 'Southpaw' : 'Orthodox';
      const zip = buildShonenCombatZip(clips, COMBAT_CLIPS, tuning, cat.label, cat.fileSlug);
      const name = `CourtRig_ShonenCombat_${cat.fileSlug}_${stanceTag}_60fps.zip`;
      triggerFileDownload(zip, name, 'application/zip');
      showToast(`Downloaded ${name} (${clips.length} moves ready for Blender & Unity).`);
    },
    [tuning, showToast],
  );

  const handleExportCustomComboZip = useCallback(() => {
    if (customComboClips.length === 0) return;
    const stanceTag = tuning.mirror ? 'Southpaw' : 'Orthodox';
    const zip = buildShonenCombatZip(
      customComboClips,
      COMBAT_CLIPS,
      tuning,
      `Custom Combo (${customComboClips.length} hits)`,
      `CustomCombo_${customComboClips.length}Hits`,
    );
    const name = `CourtRig_ShonenCombat_CustomCombo_${customComboClips.length}Hits_${stanceTag}_60fps.zip`;
    triggerFileDownload(zip, name, 'application/zip');
    showToast(`Downloaded Custom Combo pack (${customComboClips.length} moves).`);
  }, [customComboClips, tuning, showToast]);

  // Auto-equip Dual Pistols, Quincy Reishi Bow, or Katana to match the active combo unless weapon is locked
  const isPistolsClipActive = activeTracks.some(
    (t) => t.clip.weaponMode === 'dualPistols' || t.clip.category === 'gunslinger',
  );
  const isBowClipActive = activeTracks.some(
    (t) => t.clip.weaponMode === 'reishiBow' || t.clip.category === 'quincy',
  );
  const isSwordClipActive = activeTracks.some(
    (t) => t.clip.weaponMode === 'katana' || t.clip.category === 'soulreaper',
  );
  useEffect(() => {
    setViewportOptions((prev) => {
      if (prev.swordLocked) return prev;
      const nextPistols = isPistolsClipActive;
      const nextBow = nextPistols ? false : isBowClipActive;
      const nextSword = nextPistols || nextBow ? false : isSwordClipActive;
      if (
        prev.showPistols === nextPistols &&
        prev.showBow === nextBow &&
        prev.showSword === nextSword
      ) {
        return prev;
      }
      return { ...prev, showPistols: nextPistols, showBow: nextBow, showSword: nextSword };
    });
  }, [isPistolsClipActive, isBowClipActive, isSwordClipActive]);

  useEffect(() => {
    const unlock = () => combatAudioEngine.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (exportOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        handleStepFrame(e.shiftKey ? 5 : 1);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        handleStepFrame(e.shiftKey ? -5 : -1);
      } else if (e.code === 'KeyC' && currentTrack.effectiveContacts.length > 0) {
        e.preventDefault();
        handleScrubFrame(currentTrack.effectiveContacts[0]);
      } else if (e.code === 'KeyX' && !currentClip.isLoop) {
        e.preventDefault();
        handleScrubFrame(currentTrack.effectiveCancel);
      } else if (e.code === 'KeyR') {
        e.preventDefault();
        handleRandomizeCombo();
      } else if (e.code === 'KeyK') {
        e.preventDefault();
        setViewportOptions((prev) => {
          const nextSword = !prev.showSword;
          return {
            ...prev,
            showSword: nextSword,
            showBow: nextSword ? false : prev.showBow,
            showPistols: nextSword ? false : prev.showPistols,
            swordLocked: true,
          };
        });
      } else if (e.code === 'KeyB') {
        e.preventDefault();
        setViewportOptions((prev) => {
          const nextBow = !prev.showBow;
          return {
            ...prev,
            showBow: nextBow,
            showSword: nextBow ? false : prev.showSword,
            showPistols: nextBow ? false : prev.showPistols,
            swordLocked: true,
          };
        });
      } else if (e.code === 'KeyG') {
        e.preventDefault();
        setViewportOptions((prev) => {
          const nextPistols = !prev.showPistols;
          return {
            ...prev,
            showPistols: nextPistols,
            showBow: nextPistols ? false : prev.showBow,
            showSword: nextPistols ? false : prev.showSword,
            swordLocked: true,
          };
        });
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        combatAudioEngine.unlock();
        setSfxConfig((prev) => ({ ...prev, enabled: !prev.enabled }));
      } else if (e.code === 'KeyO') {
        e.preventDefault();
        setViewportOptions((prev) => ({ ...prev, autoOrbit: !prev.autoOrbit }));
      } else if (e.code === 'KeyH') {
        e.preventDefault();
        setDockCollapsed((c) => !c);
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((o) => !o);
      } else if (e.key === 'Escape' && shortcutsOpen) {
        setShortcutsOpen(false);
      } else if (e.key >= '1' && e.key <= '5') {
        const cam = CAMERA_OPTIONS[Number(e.key) - 1];
        if (cam) {
          e.preventDefault();
          setCameraPreset(cam.id);
          setCameraResetNonce((n) => n + 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    exportOpen,
    handleStepFrame,
    handleScrubFrame,
    handleRandomizeCombo,
    currentTrack,
    currentClip,
    shortcutsOpen,
  ]);

  const activeChainPreset = activeChainId
    ? COMBAT_CHAIN_PRESETS.find((p) => p.id === activeChainId) ?? null
    : null;
  const activeAccent = getAccentStyles(activeChainPreset?.accent ?? 'crimson', true);
  const friendlyPhase = getFriendlyPhaseLabel(telemetry.phaseLabel);
  const totalFrames = Math.max(1, currentTrack.effectiveTotalFrames);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0B0B11] text-slate-100">
      {/* 100% Full-Bleed 3D Shonen Dojo Viewport */}
      <div className="absolute inset-0">
        <CombatViewport3D
          tracks={activeTracks}
          activeTrackIndex={safeTrackIndex}
          currentFrame={currentFrame}
          isPlaying={isPlaying}
          playbackSpeed={playbackSpeed * tuning.attackSpeed}
          mirror={tuning.mirror}
          cameraPreset={cameraPreset}
          cameraResetNonce={cameraResetNonce}
          viewportOptions={viewportOptions}
          sfxConfig={sfxConfig}
          onFrameAdvance={handleFrameAdvance}
          onImpactHit={handleImpactHit}
        />
      </div>

      {/* Top Navigation Bar — Clean 3-Zone Obsidian & Crimson Shonen Header */}
      <header className="pointer-events-auto relative z-20 border-b border-[#25283B] bg-[#0D0E17]/95 shadow-lg shadow-black/50">
        <div className="h-[3px] w-full bg-gradient-to-r from-rose-500 via-amber-400 to-cyan-400" />
        <div className="flex items-center justify-between gap-8 px-6 py-2.5">
          {/* Zone 1: Brand + Mode Switcher */}
          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={() => {
                setCameraPreset('broadcast');
                setCameraResetNonce((n) => n + 1);
              }}
              className="inline-flex items-center gap-2.5 font-display text-2xl font-bold tracking-tight text-white hover:text-rose-200 whitespace-nowrap shrink-0"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-rose-500 to-amber-500 text-slate-950 shadow-sm">
                <Swords className="h-4 w-4" />
              </span>
              <span>CourtRig</span>
            </button>
            {modeSwitcher}
          </div>

          {/* Zone 2: 4 Plain-English Single-Line Studio Nav Links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-semibold text-slate-300">
            {(
              [
                { id: 'combos', label: 'Flashy Combos' },
                { id: 'playbook', label: 'All Moves' },
                { id: 'builder', label: 'Build Combo' },
                { id: 'audio', label: 'Sound & Music' },
              ] as const
            ).map((item) => {
              const active = !dockCollapsed && dockTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setDockTab(item.id);
                    setDockCollapsed(false);
                  }}
                  className={`whitespace-nowrap shrink-0 transition-colors hover:text-white ${
                    active
                      ? 'text-white underline decoration-rose-500 decoration-2 underline-offset-8'
                      : ''
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Export CTA */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setExportOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-500 px-4 py-2 text-xs font-bold text-white shadow-md shadow-rose-500/25 hover:bg-rose-400 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Export Pack
            </button>
          </div>
        </div>
      </header>

      {/* Top-Left Beginner-Friendly "Now Playing" Shonen HUD */}
      <div className="pointer-events-auto absolute left-5 top-[70px] z-10 w-[370px] max-w-[calc(100vw-2.5rem)] rounded-xl border border-[#2A2D42] bg-[#10111C]/90 px-4 py-3.5 shadow-2xl">
        {/* Clean Unboxed Metadata Kicker */}
        <div className="flex items-center justify-between gap-2 text-xs font-semibold">
          <div className="flex items-center gap-2 truncate">
            <span
              className={
                activePoseSpec
                  ? 'text-violet-300'
                  : playingCustomCombo && randomComboMeta
                    ? 'text-cyan-300'
                    : activeChainPreset
                      ? activeAccent.kicker
                      : 'text-rose-300'
              }
            >
              {activePoseSpec
                ? `Pose Library · ${activePoseSpec.categoryLabel}`
                : playingCustomCombo
                  ? randomComboMeta
                    ? `${randomComboMeta.title} · ${randomComboMeta.routeLabel}`
                    : 'My Custom Combo'
                  : activeChainPreset
                    ? activeChainPreset.label
                    : currentClip.categoryLabel}
            </span>
            {activeTracks.length > 1 && (
              <>
                <span className="text-slate-600" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-300 tabular-nums">
                  Move {safeTrackIndex + 1} of {activeTracks.length}
                </span>
              </>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {activePoseSpec ? (
              <button
                type="button"
                onClick={() =>
                  handleExportPosePack(
                    [activePoseSpec],
                    activePoseSpec.name,
                    activePoseSpec.id.replace(/^pose_/, ''),
                  )
                }
                title="Download this pose for Blender & Unity"
                className="inline-flex items-center gap-1 rounded-md border border-violet-400/50 bg-violet-500/20 px-2 py-0.5 text-[11px] font-bold text-violet-200 hover:bg-violet-500/35 transition-colors"
              >
                <Download className="h-3 w-3" /> Export Pose
              </button>
            ) : playingCustomCombo && randomComboMeta ? (
              <button
                type="button"
                onClick={() => handleRandomizeCombo()}
                title="Re-roll another random combo (Press R)"
                className="inline-flex items-center gap-1 rounded-md border border-cyan-400/50 bg-cyan-500/15 px-2 py-0.5 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/30 transition-colors"
              >
                <Shuffle className="h-3 w-3" /> Re-Roll
              </button>
            ) : null}
            <span className={`font-bold ${activePoseSpec ? 'text-violet-300' : friendlyPhase.cls}`}>
              {activePoseSpec ? 'Pose Hold' : friendlyPhase.label}
            </span>
          </div>
        </div>

        {/* Big Punchy Readable Move Title */}
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-white leading-tight">
          {currentClip.title.replace(/^★\s*/, '')}
        </h1>

        {/* Clickable 5-Step Combo Progress Bar (Jump to any hit in 1 click!) */}
        {activeTracks.length > 1 && (
          <div className="mt-3">
            <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${activeTracks.length}, minmax(0, 1fr))` }}>
              {activeTracks.map((tr, idx) => {
                const isCurrent = idx === safeTrackIndex;
                const isDone = idx < safeTrackIndex;
                return (
                  <button
                    key={`${tr.clip.id}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveTrackIndex(idx);
                      setCurrentFrame(0);
                    }}
                    title={`Jump to Move ${idx + 1}: ${tr.clip.shortTitle}`}
                    className={`group flex flex-col items-start rounded-md px-2 py-1.5 text-left transition-colors ${
                      isCurrent
                        ? 'bg-rose-500 text-white shadow-sm'
                        : isDone
                          ? 'bg-[#1F2235] text-slate-200 hover:bg-[#2A2E47]'
                          : 'bg-[#171928] text-slate-400 hover:bg-[#23263B] hover:text-slate-200'
                    }`}
                  >
                    <span className="font-mono text-[10px] font-bold opacity-80 tabular-nums">
                      0{idx + 1}
                    </span>
                    <span className="w-full truncate text-[11px] font-semibold leading-tight">
                      {tr.clip.shortTitle.replace(/^★\s*/, '').replace(/^[^·]+·\s*/, '')}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Quiet Footer Row with Optional Pro Frame Data Toggle */}
        <div className="mt-2.5 flex items-center justify-between border-t border-[#222436] pt-2 text-xs text-slate-400">
          <span>
            {viewportOptions.showPistols
              ? 'Dual Spirit Pistols'
              : viewportOptions.showBow
                ? 'Quincy Reishi Bow'
                : viewportOptions.showSword
                  ? 'Katana Equipped'
                  : 'Hand-to-Hand'}
            <span className="mx-1.5 text-slate-600" aria-hidden="true">
              ·
            </span>
            {tuning.mirror ? 'Left Lead' : 'Right Lead'}
          </span>
          <button
            type="button"
            onClick={() => setShowProStats((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-white transition-colors"
          >
            <Info className="h-3.5 w-3.5" />
            {showProStats ? 'Hide Stats' : 'Frame Data'}
          </button>
        </div>

        {/* Collapsible Animator Frame Data (Hidden by default so beginners aren't overwhelmed) */}
        {showProStats && (
          <div className="mt-2 grid grid-cols-3 gap-2 border-t border-[#222436] pt-2 font-mono text-xs tabular-nums">
            <div>
              <div className="text-[11px] text-slate-400">Reach</div>
              <div className="font-semibold text-emerald-300">
                {telemetry.forwardReachM.toFixed(2)} m
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Speed</div>
              <div className="font-semibold text-cyan-300">
                {telemetry.limbVelocityMps.toFixed(1)} m/s
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Foot Slide</div>
              <div className="font-semibold text-emerald-300">
                {(currentAudit?.maxPlantedFootSlideCm ?? 0).toFixed(2)} cm
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Top-Right Clean Camera Angles + Orbit + Help */}
      <div className="pointer-events-auto absolute right-5 top-[70px] z-20 flex items-center gap-1 rounded-xl border border-[#2A2D42] bg-[#10111C]/90 p-1.5 shadow-xl">
        {CAMERA_OPTIONS.map((cam) => (
          <button
            key={cam.id}
            type="button"
            onClick={() => {
              setCameraPreset(cam.id);
              setCameraResetNonce((n) => n + 1);
            }}
            title={`${cam.label} (Press ${cam.keyHint})`}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              cameraPreset === cam.id
                ? 'bg-white text-slate-950'
                : 'text-slate-300 hover:bg-[#1E2032] hover:text-white'
            }`}
          >
            {cam.label}
          </button>
        ))}
        <div className="mx-0.5 h-5 w-[1px] bg-[#2B2E44]" />
        <button
          type="button"
          onClick={() => setViewportOptions((prev) => ({ ...prev, autoOrbit: !prev.autoOrbit }))}
          title="Spin Camera Around Fighter (Press O)"
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            viewportOptions.autoOrbit
              ? 'bg-cyan-400 text-slate-950'
              : 'text-slate-300 hover:bg-[#1E2032] hover:text-white'
          }`}
        >
          <Orbit className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Spin</span>
        </button>
        <button
          type="button"
          onClick={() => setShortcutsOpen((o) => !o)}
          title="Keyboard Shortcuts (?)"
          aria-label="Keyboard shortcuts"
          className={`rounded-lg p-1.5 transition-colors ${
            shortcutsOpen
              ? 'bg-amber-400 text-slate-950'
              : 'text-slate-300 hover:bg-[#1E2032] hover:text-white'
          }`}
        >
          <Keyboard className="h-4 w-4" />
        </button>
      </div>

      {/* Keyboard Shortcuts Popover */}
      {shortcutsOpen && (
        <div className="pointer-events-auto absolute right-5 top-[122px] z-30 w-72 rounded-xl border border-[#30344D] bg-[#121320] p-4 shadow-2xl">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-sm font-bold text-white">Keyboard Shortcuts</span>
            <button
              type="button"
              onClick={() => setShortcutsOpen(false)}
              className="rounded p-1 text-slate-400 hover:text-white"
              aria-label="Close shortcuts"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-2">
            {SHORTCUT_LIST.map((item) => (
              <div key={item.keys} className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-300">{item.desc}</span>
                <kbd className="shrink-0 rounded border border-[#2D3048] bg-[#1A1C2C] px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
                  {item.keys}
                </kbd>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live Shonen Hit Counter (Pops up dynamically on strikes!) */}
      {comboHud.visible && !shortcutsOpen && (
        <div className="pointer-events-none absolute right-5 top-[124px] z-10 flex flex-col items-end">
          <div
            className={`rounded-xl border px-4 py-2.5 text-right shadow-2xl ${
              comboHud.isFinisher
                ? 'border-rose-400 bg-rose-950/90'
                : 'border-amber-400/70 bg-[#121320]/92'
            }`}
          >
            <div className="flex items-baseline justify-end gap-1.5">
              <span
                className={`font-display text-4xl font-bold leading-none tabular-nums ${
                  comboHud.isFinisher ? 'text-rose-300' : 'text-amber-400'
                }`}
              >
                {comboHud.hits}
              </span>
              <span className="font-display text-lg font-bold text-white">
                {comboHud.hits === 1 ? 'HIT' : 'HITS'}
              </span>
            </div>
            <div className="text-xs font-bold tracking-wide text-rose-300">{comboHud.tag}</div>
          </div>
        </div>
      )}

      {/* Toast Confirmation */}
      {toast && (
        <div className="pointer-events-auto absolute right-5 top-[200px] z-30 max-w-md rounded-xl border border-emerald-400/50 bg-[#0F2420] px-4 py-3 text-xs font-medium text-emerald-100 shadow-2xl">
          {toast}
        </div>
      )}

      {/* Bottom Collapsible Shonen Control Dock */}
      <div className="pointer-events-auto absolute bottom-0 left-0 right-0 z-20 border-t border-[#2A2D42] bg-[#0F101A]/96 shadow-2xl">
        {/* Clean, Spacious Playback Bar */}
        <div className="flex flex-wrap items-center gap-3 border-b border-[#1E2030] px-5 py-2.5">
          {/* Play / Pause & Step */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => handleStepFrame(-1)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#2C2F46] bg-[#181A2A] text-slate-200 hover:border-slate-400 hover:text-white"
              title="Previous Frame"
              aria-label="Previous Frame"
            >
              <SkipBack className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-500 px-4 text-sm font-bold text-white shadow-sm shadow-rose-500/25 hover:bg-rose-400 transition-colors whitespace-nowrap"
              title="Play or Pause (Space)"
            >
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {isPlaying ? 'Pause' : 'Play'}
            </button>
            <button
              type="button"
              onClick={() => handleStepFrame(1)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#2C2F46] bg-[#181A2A] text-slate-200 hover:border-slate-400 hover:text-white"
              title="Next Frame"
              aria-label="Next Frame"
            >
              <SkipForward className="h-4 w-4" />
            </button>
          </div>

          {/* Interactive Timeline Scrubber */}
          <div className="flex min-w-[200px] flex-1 flex-col gap-1">
            <div className="relative flex h-6 items-center">
              <input
                type="range"
                min={0}
                max={totalFrames}
                step={1}
                value={Math.min(totalFrames, Math.round(currentFrame))}
                onChange={(e) => handleScrubFrame(Number(e.target.value))}
                className="relative z-10 h-1.5 w-full cursor-pointer accent-rose-500"
                aria-label="Animation timeline scrubber"
              />
              {!currentClip.isLoop && (
                <div className="pointer-events-none absolute inset-x-0 top-0 bottom-0">
                  {currentTrack.effectiveContacts.map((cf, idx) => (
                    <button
                      key={`c-${idx}-${cf}`}
                      type="button"
                      onClick={() => handleScrubFrame(cf)}
                      style={{ left: `${(cf / totalFrames) * 100}%` }}
                      title={`Jump to Hit Frame ${cf}`}
                      className="pointer-events-auto absolute top-0 z-20 -translate-x-1/2 rounded bg-rose-500 px-1.5 text-[10px] font-bold text-white shadow hover:scale-105"
                    >
                      Hit
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => handleScrubFrame(currentTrack.effectiveCancel)}
                    style={{ left: `${(currentTrack.effectiveCancel / totalFrames) * 100}%` }}
                    title={`Jump to Next-Move Chain Frame ${currentTrack.effectiveCancel}`}
                    className="pointer-events-auto absolute bottom-0 z-20 -translate-x-1/2 rounded bg-amber-400 px-1.5 text-[10px] font-bold text-slate-950 shadow hover:scale-105"
                  >
                    Chain
                  </button>
                </div>
              )}
            </div>
            {/* Color-Coded Progress Track */}
            {!currentClip.isLoop &&
              (() => {
                const firstC = currentTrack.effectiveContacts[0] ?? 10;
                const lastC =
                  currentTrack.effectiveContacts[currentTrack.effectiveContacts.length - 1] ??
                  firstC;
                const cancelF = Math.max(lastC, currentTrack.effectiveCancel);
                const pct = (f: number) => `${Math.max(0, Math.min(100, (f / totalFrames) * 100))}%`;
                return (
                  <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-[#1C1E2E]">
                    <div
                      className="absolute inset-y-0 left-0 bg-cyan-500/55"
                      style={{ width: pct(firstC) }}
                    />
                    <div
                      className="absolute inset-y-0 bg-rose-500/80"
                      style={{ left: pct(firstC), width: pct(Math.max(2, lastC - firstC + 2)) }}
                    />
                    <div
                      className="absolute inset-y-0 bg-amber-400/80"
                      style={{ left: pct(lastC), width: pct(Math.max(1, cancelF - lastC)) }}
                    />
                    <div
                      className="absolute inset-y-0 bg-emerald-500/55"
                      style={{ left: pct(cancelF), width: pct(Math.max(0, totalFrames - cancelF)) }}
                    />
                  </div>
                );
              })()}
          </div>

          {/* Right Quick Controls: Frame · Speed · Sword · Sound · Hide */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="font-mono text-xs font-semibold text-slate-300 tabular-nums">
              {String(Math.round(currentFrame)).padStart(2, '0')} / {totalFrames}f
            </span>

            <div className="flex items-center rounded-lg border border-[#2C2F46] bg-[#161826] p-0.5">
              {SPEED_PRESETS.map((spd) => (
                <button
                  key={spd.value}
                  type="button"
                  onClick={() => setPlaybackSpeed(spd.value)}
                  className={`rounded-md px-2 py-1 font-mono text-xs font-semibold transition-colors whitespace-nowrap ${
                    playbackSpeed === spd.value
                      ? 'bg-amber-400 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {spd.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                setViewportOptions((prev) => {
                  const nextPistols = !prev.showPistols;
                  return {
                    ...prev,
                    showPistols: nextPistols,
                    showBow: nextPistols ? false : prev.showBow,
                    showSword: nextPistols ? false : prev.showSword,
                    swordLocked: true,
                  };
                })
              }
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                viewportOptions.showPistols
                  ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                  : 'border-[#2C2F46] bg-[#181A2A] text-slate-300 hover:text-white'
              }`}
              title="Equip or hide the Dual Spirit Pistols (Press G)"
            >
              <Zap className="h-3.5 w-3.5" />
              Pistols: {viewportOptions.showPistols ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() =>
                setViewportOptions((prev) => {
                  const nextBow = !prev.showBow;
                  return {
                    ...prev,
                    showBow: nextBow,
                    showSword: nextBow ? false : prev.showSword,
                    showPistols: nextBow ? false : prev.showPistols,
                    swordLocked: true,
                  };
                })
              }
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                viewportOptions.showBow
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-[#2C2F46] bg-[#181A2A] text-slate-300 hover:text-white'
              }`}
              title="Equip or hide the Quincy Reishi Spirit Bow (Press B)"
            >
              <Crosshair className="h-3.5 w-3.5" />
              Bow: {viewportOptions.showBow ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() =>
                setViewportOptions((prev) => {
                  const nextSword = !prev.showSword;
                  return {
                    ...prev,
                    showSword: nextSword,
                    showBow: nextSword ? false : prev.showBow,
                    showPistols: nextSword ? false : prev.showPistols,
                    swordLocked: true,
                  };
                })
              }
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                viewportOptions.showSword
                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                  : 'border-[#2C2F46] bg-[#181A2A] text-slate-300 hover:text-white'
              }`}
              title="Equip or hide the Katana sword (Press K)"
            >
              {viewportOptions.swordLocked ? (
                <Lock className="h-3.5 w-3.5" />
              ) : (
                <Swords className="h-3.5 w-3.5" />
              )}
              Sword: {viewportOptions.showSword ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() => {
                combatAudioEngine.unlock();
                setSfxConfig((prev) => ({ ...prev, enabled: !prev.enabled }));
              }}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                sfxConfig.enabled
                  ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                  : 'border-[#2C2F46] bg-[#181A2A] text-slate-400 hover:text-white'
              }`}
              title="Toggle combat sound effects (Press M)"
            >
              {sfxConfig.enabled ? (
                <Volume2 className="h-4 w-4" />
              ) : (
                <VolumeX className="h-4 w-4" />
              )}
              Sound
            </button>

            <button
              type="button"
              onClick={() => setDockCollapsed((c) => !c)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2C2F46] bg-[#181A2A] px-3 text-xs font-bold text-slate-200 hover:border-slate-400 hover:text-white whitespace-nowrap"
            >
              {dockCollapsed ? (
                <>
                  <ChevronUp className="h-4 w-4" /> Show Menu
                </>
              ) : (
                <>
                  <ChevronDown className="h-4 w-4" /> Hide Menu
                </>
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Workspace Panel */}
        {!dockCollapsed && (
          <div className="px-5 py-3.5">
            {/* Beginner-Friendly Workspace Tabs */}
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-[#161826] p-1 border border-[#26293E]">
                {(
                  [
                    { id: 'combos', label: 'Flashy Combos', icon: Zap },
                    { id: 'playbook', label: `All Moves (${COMBAT_CLIPS.length})`, icon: Flame },
                    { id: 'poses', label: `Pose Library (${allPoseSpecs.length})`, icon: Sparkles },
                    { id: 'builder', label: 'Build Combo', icon: Layers },
                    { id: 'audio', label: 'Sound & Music', icon: Music },
                    { id: 'dojo', label: 'Camera & Scene', icon: Camera },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  const active = dockTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDockTab(t.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-rose-500 text-white shadow-sm'
                          : 'text-slate-300 hover:bg-[#22253A] hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {/* Contextual Right-Side Helper Controls per Tab */}
              {dockTab === 'combos' && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-[#161826] p-1 border border-[#26293E]">
                  {(
                    [
                      {
                        id: 'featured',
                        label: `Top ${COMBAT_CHAIN_PRESETS.filter((p) => p.featured).length} Flashy`,
                      },
                      { id: 'pistols', label: 'Dual Pistols' },
                      { id: 'bow', label: 'Quincy Bow' },
                      { id: 'sword', label: 'Sword Combos' },
                      { id: 'h2h', label: 'Hand-to-Hand' },
                      { id: 'all', label: `All (${COMBAT_CHAIN_PRESETS.length})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setComboShelfFilter(f.id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                        comboShelfFilter === f.id
                          ? 'bg-white text-slate-950'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                  {customComboIds.length > 0 && (
                    <button
                      type="button"
                      onClick={startCustomComboPreview}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                        playingCustomCombo
                          ? 'bg-amber-400 text-slate-950'
                          : 'text-amber-300 hover:bg-[#22253A]'
                      }`}
                    >
                      My Custom ({customComboIds.length})
                    </button>
                  )}
                </div>
              )}

              {dockTab === 'playbook' && (
                <button
                  type="button"
                  onClick={() => handleCategoryQuickExport(categoryFilter)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/50 bg-rose-500/15 px-3.5 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/25 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download {getCombatCategoryDef(categoryFilter).shortLabel} (
                  {visibleCategoryClips.length})
                </button>
              )}

              {dockTab === 'poses' && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCaptureCurrentFramePose}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/50 bg-cyan-500/15 px-3 py-1.5 text-xs font-bold text-cyan-200 hover:bg-cyan-500/25 whitespace-nowrap"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    Capture Current Frame
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleExportPosePack(
                        visiblePoseSpecs,
                        `Shonen Pose Library (${poseCategoryFilter})`,
                        `PosePack_${poseCategoryFilter}`,
                      )
                    }
                    disabled={visiblePoseSpecs.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-violet-400/50 bg-violet-500/15 px-3 py-1.5 text-xs font-bold text-violet-200 hover:bg-violet-500/25 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export Poses ({visiblePoseSpecs.length})
                  </button>
                </div>
              )}
            </div>

            {/* TAB 1 (DEFAULT): FLASHY COMBOS SHOWCASE + WEAPON-CLASS RANDOM COMBO GENERATOR */}
            {dockTab === 'combos' && (
              <div className="space-y-3">
                {/* Smart Weapon-Class Randomizer Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-cyan-500/30 bg-[#141727] px-3.5 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                      Random Combo Class:
                    </span>
                    <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#0E101C] p-1 border border-[#252940]">
                      {RANDOMIZER_WEAPON_CLASSES.map((wc) => {
                        const active = randomizerClass === wc.id;
                        const activeCls =
                          wc.id === 'h2h'
                            ? 'bg-amber-400 text-slate-950'
                            : wc.id === 'sword'
                              ? 'bg-rose-500 text-white'
                              : wc.id === 'bow'
                                ? 'bg-cyan-400 text-slate-950'
                                : 'bg-violet-500 text-white';
                        return (
                          <button
                            key={wc.id}
                            type="button"
                            onClick={() => setRandomizerClass(wc.id)}
                            className={`rounded-md px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap ${
                              active ? activeCls : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            {wc.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 rounded-lg bg-[#0E101C] p-1 border border-[#252940]">
                      {([4, 5] as const).map((len) => (
                        <button
                          key={len}
                          type="button"
                          onClick={() => setRandomizerLength(len)}
                          className={`rounded-md px-2 py-1 text-xs font-bold transition-colors ${
                            randomizerLength === len
                              ? 'bg-white text-slate-950'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {len} Moves
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRandomizeCombo()}
                      title="Generate a coherent random combo from the chosen weapon class (Press R)"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-violet-500 px-4 py-1.5 text-xs font-extrabold text-white shadow-md shadow-cyan-500/20 hover:from-cyan-400 hover:to-violet-400 transition-all whitespace-nowrap"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                      Randomize Combo
                    </button>
                  </div>
                </div>

                <div
                  className={`grid gap-3 overflow-y-auto pr-1 ${
                    comboShelfFilter === 'featured'
                      ? 'max-h-[210px] grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6'
                      : 'max-h-[210px] grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                  }`}
                >
                {visibleComboPresets.map((preset) => {
                  const isActive = !playingCustomCombo && activeChainId === preset.id;
                  const styles = getAccentStyles(preset.accent, isActive);
                  const styleText =
                    preset.styleType === 'pistols'
                      ? 'Dual Pistols'
                      : preset.styleType === 'bow'
                        ? 'Quincy Bow'
                        : preset.styleType === 'sword'
                          ? 'Sword'
                          : 'Hand-to-Hand';
                  const hitsText = `${preset.hitCount ?? preset.clipIds.length} Hits`;

                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => selectChainPreset(preset.id)}
                      className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition-all ${styles.card}`}
                    >
                      <div>
                        {/* Clean Unboxed Kicker Row */}
                        <div className="flex items-center justify-between gap-2 text-xs font-bold">
                          <span className={styles.kicker}>
                            {styleText}
                            <span className="mx-1.5 text-slate-500" aria-hidden="true">
                              ·
                            </span>
                            {preset.clipIds.length} Moves
                            <span className="mx-1.5 text-slate-500" aria-hidden="true">
                              ·
                            </span>
                            {hitsText}
                          </span>
                          {isActive && (
                            <span className="font-mono text-[11px] font-bold text-white">
                              Playing
                            </span>
                          )}
                        </div>

                        {/* Bold Title */}
                        <div className="mt-1.5 font-display text-xl font-bold tracking-tight text-white leading-snug">
                          {preset.label}
                        </div>

                        {/* Plain-English Tagline */}
                        <p className="mt-1 text-xs leading-relaxed text-slate-300 line-clamp-2">
                          {preset.tagline ?? preset.description}
                        </p>
                      </div>

                      {/* Bottom Action Hint */}
                      <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-2.5 text-xs font-semibold">
                        <span className={isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-200'}>
                          {isActive ? 'Now Playing in Dojo' : 'Click to Play Full Combo'}
                        </span>
                        <Play
                          className={`h-3.5 w-3.5 ${
                            isActive ? 'text-white fill-white' : 'text-slate-400 group-hover:text-white'
                          }`}
                        />
                      </div>
                    </button>
                  );
                })}
                </div>
              </div>
            )}

            {/* TAB 2: ALL MOVES (71 INDIVIDUAL MOVES) */}
            {dockTab === 'playbook' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {COMBAT_CATEGORIES.map((cat) => {
                      const count = getCombatClipsByCategory(cat.id).length;
                      const active = categoryFilter === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setCategoryFilter(cat.id)}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                            active
                              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                              : 'border-[#26293E] bg-[#161826] text-slate-300 hover:border-slate-500 hover:text-white'
                          }`}
                        >
                          {cat.shortLabel} ({count})
                        </button>
                      );
                    })}
                  </div>

                  {/* Easy Search + Role Filter */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search any move..."
                        className="w-48 rounded-lg border border-[#2C2F46] bg-[#131420] py-1.5 pl-8 pr-7 text-xs text-white placeholder:text-slate-400 focus:border-cyan-400 focus:outline-none"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                          aria-label="Clear search"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1 rounded-lg bg-[#161826] p-0.5 border border-[#26293E]">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'rush', label: 'Light' },
                          { id: 'heavy', label: 'Heavy' },
                          { id: 'finisher', label: 'Finishers' },
                          { id: 'favorites', label: `Starred (${favoriteIds.length})` },
                        ] as const
                      ).map((rf) => (
                        <button
                          key={rf.id}
                          type="button"
                          onClick={() => setRoleFilter(rf.id)}
                          className={`rounded-md px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap ${
                            roleFilter === rf.id
                              ? 'bg-amber-400 text-slate-950'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          {rf.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid max-h-[175px] grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-4">
                  {filteredPlaybookClips.length === 0 ? (
                    <div className="col-span-full rounded-xl border border-[#25283B] bg-[#151623] py-6 text-center text-sm text-slate-400">
                      No moves match your search. Try clearing the search box or switching styles.
                    </div>
                  ) : (
                    filteredPlaybookClips.map((clip) => {
                      const tr = solvedTrackMap.get(clip.id)!;
                      const isSelected = currentClip.id === clip.id && !activeChainId;
                      const isFav = favoriteSet.has(clip.id);
                      const isPistols =
                        clip.weaponMode === 'dualPistols' || clip.category === 'gunslinger';
                      const isBow = clip.weaponMode === 'reishiBow' || clip.category === 'quincy';
                      const isSword = clip.weaponMode === 'katana' || clip.category === 'soulreaper';
                      return (
                        <div
                          key={clip.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => selectSingleClip(clip.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              selectSingleClip(clip.id);
                            }
                          }}
                          className={`group flex cursor-pointer flex-col justify-between rounded-xl border p-3 text-left transition-colors ${
                            isSelected
                              ? 'border-rose-400 bg-rose-950/40'
                              : 'border-[#25283B] bg-[#161724] hover:border-slate-500 hover:bg-[#1B1D2D]'
                          }`}
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-sm font-bold text-white leading-snug line-clamp-1">
                                {clip.title.replace(/^★\s*/, '')}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleFavorite(clip.id);
                                }}
                                title={isFav ? 'Remove from Starred' : 'Star this move'}
                                className={`shrink-0 rounded p-0.5 transition-colors ${
                                  isFav
                                    ? 'text-amber-400'
                                    : 'text-slate-500 hover:text-amber-300'
                                }`}
                              >
                                <Star
                                  className="h-3.5 w-3.5"
                                  fill={isFav ? 'currentColor' : 'none'}
                                />
                              </button>
                            </div>

                            <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-400">
                              <span
                                className={
                                  isPistols
                                    ? 'text-rose-300 font-semibold'
                                    : isBow
                                      ? 'text-sky-300 font-semibold'
                                      : isSword
                                        ? 'text-cyan-300 font-semibold'
                                        : 'text-amber-300 font-semibold'
                                }
                              >
                                {isPistols
                                  ? 'Dual Pistols'
                                  : isBow
                                    ? 'Quincy Bow'
                                    : isSword
                                      ? 'Sword'
                                      : 'Hand-to-Hand'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{clip.categoryLabel}</span>
                            </div>
                          </div>

                          <div className="mt-2.5 flex items-center justify-between border-t border-white/5 pt-2 text-xs">
                            <span className="font-mono text-slate-400 tabular-nums">
                              {tr.effectiveContacts.length || 0}{' '}
                              {tr.effectiveContacts.length === 1 ? 'hit' : 'hits'} ·{' '}
                              {(tr.effectiveTotalFrames / 60).toFixed(2)}s
                            </span>
                            {!clip.isLoop && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCustomComboIds((prev) => [...prev, clip.id]);
                                  showToast(`Added "${clip.shortTitle}" to My Custom Combo.`);
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-[#323650] bg-[#1E2033] px-2 py-0.5 text-xs font-bold text-slate-200 hover:border-amber-400 hover:text-amber-200"
                              >
                                <Plus className="h-3 w-3" /> Add
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* TAB 2.5: SHONEN POSE LIBRARY (CURATED STANCES, ACTION FREEZE-FRAMES & USER CAPTURES) */}
            {dockTab === 'poses' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {COMBAT_POSE_CATEGORIES.map((cat) => {
                      const count =
                        cat.id === 'all'
                          ? allPoseSpecs.length
                          : allPoseSpecs.filter((p) => p.category === cat.id).length;
                      const active = poseCategoryFilter === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setPoseCategoryFilter(cat.id)}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                            active
                              ? 'border-violet-400 bg-violet-500/25 text-violet-100'
                              : 'border-[#26293E] bg-[#161826] text-slate-300 hover:border-slate-500 hover:text-white'
                          }`}
                        >
                          {cat.shortLabel} ({count})
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-xs text-slate-400">
                    Click any pose to preview in 3D · Orbit, flip stance, or export to Unity & Blender
                  </span>
                </div>

                <div className="grid max-h-[210px] grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-4">
                  {visiblePoseSpecs.length === 0 ? (
                    <div className="col-span-full rounded-xl border border-[#25283B] bg-[#151623] py-6 text-center text-xs text-slate-400">
                      No captured poses yet. Pause any move in the Dojo and click “Capture Current Frame” above to save your favorite freeze-frame!
                    </div>
                  ) : (
                    visiblePoseSpecs.map((pose) => {
                      const isActive = activePoseId === pose.id;
                      const weaponBadge =
                        pose.weaponMode === 'dualPistols'
                          ? { label: 'Dual Guns', cls: 'text-violet-300' }
                          : pose.weaponMode === 'reishiBow'
                            ? { label: 'Archer', cls: 'text-cyan-300' }
                            : pose.weaponMode === 'katana'
                              ? { label: 'Sword', cls: 'text-rose-300' }
                              : { label: 'Unarmed', cls: 'text-amber-300' };
                      return (
                        <div
                          key={pose.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => selectPose(pose.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              selectPose(pose.id);
                            }
                          }}
                          className={`group flex cursor-pointer flex-col justify-between rounded-xl border p-3 text-left transition-all ${
                            isActive
                              ? 'border-violet-400 bg-violet-950/45 shadow-lg shadow-violet-500/15'
                              : 'border-[#25283B] bg-[#161724] hover:border-violet-400/50 hover:bg-[#1B1D2D]'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                              <span className={weaponBadge.cls}>
                                {weaponBadge.label}
                                <span className="mx-1 text-slate-500">·</span>
                                {pose.customClip ? 'Breathing Stance' : 'Action Freeze'}
                              </span>
                              {pose.category === 'custom' && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeleteCustomPose(pose.id);
                                  }}
                                  title="Delete captured pose"
                                  className="text-slate-500 hover:text-rose-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                            <div className="mt-1 text-sm font-bold text-white leading-snug line-clamp-1">
                              {pose.name}
                            </div>
                            <p className="mt-1 text-[11px] leading-relaxed text-slate-300 line-clamp-2">
                              {pose.tagline}
                            </p>
                          </div>

                          <div className="mt-2.5 flex items-center justify-between border-t border-white/10 pt-2 text-[11px] font-semibold">
                            <span className={isActive ? 'text-violet-200' : 'text-slate-400 group-hover:text-slate-200'}>
                              {isActive ? 'Active in Dojo' : 'Apply Pose'}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleExportPosePack(
                                  [pose],
                                  pose.name,
                                  pose.id.replace(/^pose_/, ''),
                                );
                              }}
                              className="inline-flex items-center gap-1 rounded border border-[#323650] bg-[#1E2033] px-2 py-0.5 text-[11px] font-bold text-slate-200 hover:border-violet-400 hover:text-violet-200"
                            >
                              <Download className="h-3 w-3" /> ZIP
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: BEGINNER-FRIENDLY CUSTOM COMBO BUILDER & FEEL TUNERS */}
            {dockTab === 'builder' && (
              <div className="grid max-h-[225px] grid-cols-1 gap-4 overflow-y-auto pr-1 lg:grid-cols-12">
                {/* Left: Step-by-Step Combo Creator */}
                <div className="space-y-3 rounded-xl border border-[#25283B] bg-[#151624] p-3.5 lg:col-span-7">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-sm font-bold text-white">
                        My Custom Combo ({customComboIds.length} moves)
                      </span>
                      {customComboIds.length > 0 && (
                        <span className="ml-2 font-mono text-xs text-emerald-300 tabular-nums">
                          · {customComboSummary.totalHits} hits ·{' '}
                          {customComboSummary.seconds.toFixed(1)}s
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={randomizerClass}
                        onChange={(e) =>
                          setRandomizerClass(e.target.value as RandomizerWeaponClass)
                        }
                        aria-label="Weapon class for random combo"
                        className="rounded-lg border border-[#30344D] bg-[#1C1E30] px-2.5 py-1.5 text-xs font-bold text-white focus:border-cyan-400 focus:outline-none"
                      >
                        {RANDOMIZER_WEAPON_CLASSES.map((wc) => (
                          <option key={wc.id} value={wc.id}>
                            {wc.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleRandomizeCombo()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-violet-500 px-3 py-1.5 text-xs font-bold text-white hover:from-cyan-400 hover:to-violet-400"
                      >
                        <Shuffle className="h-3.5 w-3.5" /> Randomize ({randomizerLength})
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveCustomCombo}
                        disabled={customComboIds.length === 0}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#30344D] bg-[#1C1E30] px-3 py-1.5 text-xs font-bold text-slate-200 hover:border-amber-400 disabled:opacity-40"
                      >
                        <Bookmark className="h-3.5 w-3.5 text-amber-400" /> Save
                      </button>
                      <button
                        type="button"
                        onClick={startCustomComboPreview}
                        disabled={customComboIds.length === 0}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-400 disabled:opacity-40"
                      >
                        <Play className="h-3.5 w-3.5" /> Play
                      </button>
                      <button
                        type="button"
                        onClick={handleExportCustomComboZip}
                        disabled={customComboIds.length === 0}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
                      >
                        <Download className="h-3.5 w-3.5" /> ZIP
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomComboIds([]);
                          setRandomComboMeta(null);
                        }}
                        className="rounded-lg border border-[#30344D] bg-[#1C1E30] p-1.5 text-slate-400 hover:text-rose-400"
                        title="Clear combo"
                        aria-label="Clear combo"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Active Sequence Queue */}
                  <div className="flex min-h-[42px] flex-wrap items-center gap-1.5 rounded-lg border border-[#24273B] bg-[#0F101A] p-2">
                    {customComboIds.length === 0 ? (
                      <span className="text-xs text-slate-400">
                        Pick a weapon class and click Randomize, or click moves below to build your own combo!
                      </span>
                    ) : (
                      customComboIds.map((id, idx) => {
                        const c = clipMap.get(id);
                        if (!c) return null;
                        return (
                          <span
                            key={`${id}-${idx}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-400/40 bg-rose-500/15 px-2 py-1 text-xs font-semibold text-white"
                          >
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveCustomComboItem(idx, -1)}
                              className="text-slate-300 hover:text-white disabled:opacity-25"
                              title="Move left"
                            >
                              <ArrowLeft className="h-3 w-3" />
                            </button>
                            <span className="font-mono text-amber-300">{idx + 1}.</span>
                            <span>{c.shortTitle.replace(/^★\s*/, '')}</span>
                            <button
                              type="button"
                              disabled={idx === customComboIds.length - 1}
                              onClick={() => moveCustomComboItem(idx, 1)}
                              className="text-slate-300 hover:text-white disabled:opacity-25"
                              title="Move right"
                            >
                              <ArrowRight className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setCustomComboIds((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="ml-0.5 text-slate-400 hover:text-rose-300"
                              aria-label={`Remove ${c.shortTitle}`}
                            >
                              ×
                            </button>
                          </span>
                        );
                      })
                    )}
                  </div>

                  {savedCombos.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-400">Saved:</span>
                      {savedCombos.map((slot) => (
                        <span
                          key={slot.id}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C2F46] bg-[#1C1E30] px-2.5 py-1 text-xs font-semibold text-slate-200"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setCustomComboIds(slot.clipIds);
                              setActiveChainId(null);
                              setPlayingCustomCombo(true);
                              setActiveTrackIndex(0);
                              setCurrentFrame(0);
                              setIsPlaying(true);
                            }}
                            className="hover:text-amber-300"
                          >
                            {slot.name}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSavedCombo(slot.id)}
                            className="text-slate-500 hover:text-rose-400"
                            aria-label={`Delete ${slot.name}`}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Quick-Add Palette */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {COMBAT_CATEGORIES.map((cat) => (
                        <button
                          key={`pal-${cat.id}`}
                          type="button"
                          onClick={() => setBuilderPaletteCat(cat.id)}
                          className={`rounded-md px-2.5 py-1 text-xs font-bold ${
                            builderPaletteCat === cat.id
                              ? 'bg-cyan-400 text-slate-950'
                              : 'bg-[#1D1F32] text-slate-300 hover:text-white'
                          }`}
                        >
                          {cat.shortLabel}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {builderPaletteClips.map((clip) => (
                        <button
                          key={clip.id}
                          type="button"
                          onClick={() => setCustomComboIds((prev) => [...prev, clip.id])}
                          className="inline-flex items-center gap-1 rounded-md border border-[#2C2F46] bg-[#191B2B] px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-rose-400 hover:text-white"
                        >
                          <Plus className="h-3 w-3 text-rose-400" />
                          {clip.shortTitle.replace(/^★\s*/, '')}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Right: Plain-English Feel Sliders */}
                <div className="space-y-3.5 rounded-xl border border-[#25283B] bg-[#151624] p-3.5 lg:col-span-5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-white">Combat Feel & Timing</span>
                    <button
                      type="button"
                      onClick={() =>
                        setTuning({
                          attackSpeed: 1.0,
                          impactHoldFrames: 2,
                          anticipationCoil: 1.0,
                          mirror: false,
                        })
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-slate-400 hover:text-white"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Reset
                    </button>
                  </div>

                  <label className="block space-y-1.5">
                    <div className="flex justify-between text-xs font-semibold">
                      <span className="text-slate-200">Combo Speed</span>
                      <span className="font-mono text-amber-300 tabular-nums">
                        {tuning.attackSpeed.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.75}
                      max={1.35}
                      step={0.05}
                      value={tuning.attackSpeed}
                      onChange={(e) =>
                        setTuning((t) => ({ ...t, attackSpeed: Number(e.target.value) }))
                      }
                      className="h-1.5 w-full accent-rose-500"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <div className="flex justify-between text-xs font-semibold">
                      <span className="text-slate-200">Impact Freeze (Hit-Stop)</span>
                      <span className="font-mono text-amber-300 tabular-nums">
                        {tuning.impactHoldFrames} frames
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={5}
                      step={1}
                      value={tuning.impactHoldFrames}
                      onChange={(e) =>
                        setTuning((t) => ({ ...t, impactHoldFrames: Number(e.target.value) }))
                      }
                      className="h-1.5 w-full accent-rose-500"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <div className="flex justify-between text-xs font-semibold">
                      <span className="text-slate-200">Wind-Up Power</span>
                      <span className="font-mono text-amber-300 tabular-nums">
                        {tuning.anticipationCoil.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.75}
                      max={1.35}
                      step={0.05}
                      value={tuning.anticipationCoil}
                      onChange={(e) =>
                        setTuning((t) => ({ ...t, anticipationCoil: Number(e.target.value) }))
                      }
                      className="h-1.5 w-full accent-rose-500"
                    />
                  </label>

                  <div className="flex items-center justify-between border-t border-[#24273B] pt-2.5">
                    <span className="text-xs font-semibold text-slate-200">Fighter Stance</span>
                    <button
                      type="button"
                      onClick={() => setTuning((t) => ({ ...t, mirror: !t.mirror }))}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                        tuning.mirror
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                          : 'border-[#2E324B] bg-[#1C1E30] text-slate-200 hover:text-white'
                      }`}
                    >
                      {tuning.mirror ? 'Left-Handed (Mirrored)' : 'Right-Handed (Default)'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: SOUND EFFECTS & BATTLE MUSIC */}
            {dockTab === 'audio' && (
              <CombatAudioPanel
                activeClip={currentClip}
                isSwordEquipped={viewportOptions.showSword}
                isViewportPlaying={isPlaying}
                sfxConfig={sfxConfig}
                onSfxConfigChange={setSfxConfig}
                onToast={showToast}
              />
            )}

            {/* TAB 5: CAMERA & SCENE TOGGLES */}
            {dockTab === 'dojo' && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-[#25283B] bg-[#151624] p-3.5">
                  <div className="mb-2.5 text-sm font-bold text-white">Camera Angles</div>
                  <div className="flex flex-wrap gap-2">
                    {CAMERA_OPTIONS.map((cam) => (
                      <button
                        key={cam.id}
                        type="button"
                        onClick={() => {
                          setCameraPreset(cam.id);
                          setCameraResetNonce((n) => n + 1);
                        }}
                        className={`rounded-lg border px-3.5 py-2 text-xs font-bold transition-colors ${
                          cameraPreset === cam.id
                            ? 'border-white bg-white text-slate-950'
                            : 'border-[#2D3048] bg-[#1C1E30] text-slate-200 hover:border-slate-400 hover:text-white'
                        }`}
                      >
                        {cam.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-[#25283B] bg-[#151624] p-3.5">
                  <div className="mb-2.5 text-sm font-bold text-white">Scene & Visual Effects</div>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { key: 'showPistols', label: 'Dual Spirit Pistols' },
                        { key: 'showBow', label: 'Quincy Reishi Bow' },
                        { key: 'showSword', label: 'Katana Sword' },
                        { key: 'swordLocked', label: 'Lock Weapon Choice' },
                        { key: 'showTrail', label: 'Weapon & Bullet Trails' },
                        { key: 'hitstop', label: 'Anime Hit Freeze' },
                        { key: 'cameraShake', label: 'Impact Shake' },
                        { key: 'showDummy', label: 'Training Dummy' },
                        { key: 'autoOrbit', label: 'Auto-Spin Camera' },
                        { key: 'showSwordIKHandle', label: 'Wrist IK Gizmo' },
                        { key: 'showReachRings', label: 'Floor Reach Rings' },
                        { key: 'showBones', label: 'Show Skeleton' },
                      ] as const
                    ).map((opt) => {
                      const on = viewportOptions[opt.key];
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() =>
                            setViewportOptions((prev) => {
                              const nextVal = !prev[opt.key];
                              return {
                                ...prev,
                                [opt.key]: nextVal,
                                ...(opt.key === 'showPistols'
                                  ? {
                                      swordLocked: true,
                                      showBow: nextVal ? false : prev.showBow,
                                      showSword: nextVal ? false : prev.showSword,
                                    }
                                  : {}),
                                ...(opt.key === 'showSword'
                                  ? {
                                      swordLocked: true,
                                      showBow: nextVal ? false : prev.showBow,
                                      showPistols: nextVal ? false : prev.showPistols,
                                    }
                                  : {}),
                                ...(opt.key === 'showBow'
                                  ? {
                                      swordLocked: true,
                                      showSword: nextVal ? false : prev.showSword,
                                      showPistols: nextVal ? false : prev.showPistols,
                                    }
                                  : {}),
                              };
                            })
                          }
                          className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                            on
                              ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                              : 'border-[#2D3048] bg-[#1C1E30] text-slate-400 hover:text-white'
                          }`}
                        >
                          {opt.label}: {on ? 'ON' : 'OFF'}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Unity & Blender Export Modal */}
      <CombatExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        activeClip={currentClip}
        activeCategory={categoryFilter}
        activeComboClips={activeTracks.map((t) => t.clip)}
        activeComboLabel={
          playingCustomCombo
            ? 'My Custom Combo'
            : activeChainPreset?.label ?? currentClip.shortTitle
        }
        customComboClips={customComboClips}
        tuning={tuning}
        onToast={showToast}
      />
    </div>
  );
};
