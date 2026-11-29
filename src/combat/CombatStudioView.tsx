import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  Camera,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  EyeOff,
  Flame,
  Gamepad2,
  Keyboard,
  Maximize2,
  Minimize2,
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
  SlidersHorizontal,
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
  getCombatClipsByCategory,
} from './combatClips';
import { CombatExportModal } from './CombatExportModal';
import { buildShonenCombatZip, buildShonenPoseZip } from './combatExporter';
import {
  buildAllBurstZoneMatchupsUnityZip,
  buildBurstZoneUnityZip,
} from './burstZoneExporter';
import {
  CombatCameraPresetId,
  CombatCategoryId,
  CombatClipSpec,
  CombatSolvedTrack,
  CombatTuningOptions,
  CombatViewportOptions,
  ComboContinuityMode,
} from './combatRigSpec';
import { auditAllCombatClips, solveCombatClipTrack } from './combatSolver';
import { computeComboContinuityPlan } from './adaptiveContinuity';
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
import {
  CANONICAL_BURST_MATCHUPS,
  getBurstZoneMatchup,
  resolveMatchupClip,
} from './burstZoneMatchups';
import {
  BurstCameraStyle,
  BurstQteDifficulty,
  BurstShowcaseWinner,
  BurstZoneHudState,
  BurstZonePlayMode,
  BurstZoneViewport3D,
} from './BurstZoneViewport3D';

type StudioViewMode = 'combo' | 'burst';
type LibraryTab = 'combos' | 'moves' | 'poses' | 'builder';
type ComboShelfFilter = 'featured' | 'all' | 'pistols' | 'bow' | 'sword' | 'h2h';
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
  { value: 1.0, label: '1.0x' },
];

const CAMERA_OPTIONS: Array<{ id: CombatCameraPresetId; label: string; keyHint: string }> = [
  { id: 'broadcast', label: 'Hero 3/4', keyHint: '1' },
  { id: 'side', label: 'Side View', keyHint: '2' },
  { id: 'overShoulder', label: 'Over Shoulder', keyHint: '3' },
  { id: 'front', label: 'Front', keyHint: '4' },
  { id: 'topReach', label: 'Top View', keyHint: '5' },
];

const CONTINUITY_OPTIONS: Array<{
  id: ComboContinuityMode;
  label: string;
  desc: string;
}> = [
  {
    id: 'adaptive',
    label: 'Adaptive',
    desc: 'Flash-steps melee attackers into midair and aims ranged weapons upward at launched opponents.',
  },
  {
    id: 'strictAerial',
    label: 'Strict Aerial',
    desc: 'After a launch, randomizer only allows aerial-compatible follow-ups until the opponent lands.',
  },
  {
    id: 'legacy',
    label: 'Legacy',
    desc: 'Original pre-adaptive choreography and randomizer behavior for comparison and rollback.',
  },
];

const DEFAULT_SHOWCASE_BY_CLASS: Record<RandomizerWeaponClass, string> = {
  h2h: 'chain_warp_h2h_sky',
  sword: 'chain_warp_sword_sky',
  bow: 'chain_quincy_heilig',
  pistols: 'chain_gunslinger_acro',
};

const SHORTCUT_LIST: Array<{ keys: string; desc: string }> = [
  { keys: 'Space', desc: 'Play or pause playback' },
  { keys: '← / →', desc: 'Step 1 frame (Shift: 5 frames)' },
  { keys: 'C / X', desc: 'Jump to Hit / Chain window' },
  { keys: 'R', desc: 'Randomize combo for active weapon' },
  { keys: 'F', desc: 'Toggle Focus Mode (viewport only)' },
  { keys: 'H', desc: 'Expand or collapse Move Library' },
  { keys: 'I', desc: 'Open or close Settings Inspector' },
  { keys: '1 – 5', desc: 'Switch camera angle' },
  { keys: 'K / B / G', desc: 'Toggle Sword / Bow / Dual Guns' },
  { keys: 'M', desc: 'Mute or unmute sound effects' },
  { keys: 'O', desc: 'Toggle camera turntable orbit' },
];

function cleanMoveName(raw: string): string {
  return raw.replace(/^★\s*/, '').replace(/^[^·]+·\s*/, '');
}

interface CombatStudioViewProps {
  /** Shared top-level mode switcher component rendered in the top bar */
  modeSwitcher: React.ReactNode;
}

export const CombatStudioView: React.FC<CombatStudioViewProps> = ({ modeSwitcher }) => {
  // Primary Shonen Studio View: Combo Studio vs DBZ Budokai Burst Zone Clashes
  const [studioViewMode, setStudioViewMode] = useState<StudioViewMode>('burst');

  // Burst Zone Matchup, QTE & Playback State (supports all 16 Hero vs Rival pairs!)
  const [burstWeaponA, setBurstWeaponA] = useState<RandomizerWeaponClass>('bow');
  const [burstWeaponB, setBurstWeaponB] = useState<RandomizerWeaponClass>('sword');
  const [burstPlayMode, setBurstPlayMode] = useState<BurstZonePlayMode>('showcase');
  const [burstQteDifficulty, setBurstQteDifficulty] = useState<BurstQteDifficulty>('shonen');
  const [burstCameraStyle, setBurstCameraStyle] = useState<BurstCameraStyle>('director');
  const [burstShowcaseWinner, setBurstShowcaseWinner] = useState<BurstShowcaseWinner>('alternate');
  const [burstWinStreak, setBurstWinStreak] = useState(0);
  const [burstRestartNonce, setBurstRestartNonce] = useState(0);
  const [burstMashNonce, setBurstMashNonce] = useState(0);
  const [burstFlashTone, setBurstFlashTone] = useState<BurstZoneHudState['impactFlashTone'] | null>(null);
  const [burstPerfectPopup, setBurstPerfectPopup] = useState<{ nonce: number; label: string } | null>(null);
  const lastTrackedWinnerPhaseRef = useRef<string>('intro_clash');
  const [burstHud, setBurstHud] = useState<BurstZoneHudState>({
    phase: 'intro_clash',
    roundIndex: 0,
    totalRounds: 4,
    roundLabel: 'BURST ZONE INITIATED',
    clashType: 'arrowSlice',
    tugGauge: 0,
    duelProgress: 0,
    mashCount: 0,
    clashHitCount: 0,
    perfectClashCount: 0,
    inPerfectWindow: false,
    lastPerfectNonce: 0,
    lastPerfectLabel: '',
    impactFlashNonce: 0,
    impactFlashTone: 'hero',
    peakCps: 0,
    grade: 'S',
    inSlowMo: false,
    vortexIntensity: 0.4,
    winner: null,
    finisherTitle: '',
    finisherTagline: '',
  });

  // Core weapon class, active sequence & continuity mode
  const [weaponClass, setWeaponClass] = useState<RandomizerWeaponClass>('pistols');
  const [continuityMode, setContinuityMode] = useState<ComboContinuityMode>(() =>
    loadJsonStorage<ComboContinuityMode>('courtrig_combat_continuity_mode', 'adaptive'),
  );
  const [randomizerLength, setRandomizerLength] = useState<4 | 5>(5);

  const [categoryFilter, setCategoryFilter] = useState<CombatCategoryId>('all');
  const [activeClipId, setActiveClipId] = useState<string>('gun_a01');
  const [activeChainId, setActiveChainId] = useState<string | null>('chain_gunslinger_acro');
  const [comboShelfFilter, setComboShelfFilter] = useState<ComboShelfFilter>('featured');
  const [customComboIds, setCustomComboIds] = useState<string[]>([
    'gun_a01',
    'gun_a02',
    'gun_a03',
    'gun_a04',
  ]);
  const [playingCustomCombo, setPlayingCustomCombo] = useState(false);
  const [randomComboMeta, setRandomComboMeta] = useState<RandomizedComboResult | null>(null);
  const [activePoseId, setActivePoseId] = useState<string | null>(null);
  const [poseCategoryFilter, setPoseCategoryFilter] = useState<CombatPoseCategoryId>('all');
  const [savedCustomPoses, setSavedCustomPoses] = useState<SavedCustomPose[]>(() =>
    loadJsonStorage<SavedCustomPose[]>('courtrig_combat_saved_poses', []),
  );

  // Playback state
  const [activeTrackIndex, setActiveTrackIndex] = useState(0);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [playbackSpeed, setPlaybackSpeed] = useState(0.75);

  // Biomechanics & viewport options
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

  // Library search, filters & saved lists
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<PlaybookRoleFilter>('all');
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() =>
    loadJsonStorage<string[]>('courtrig_combat_favorites', [
      'gun_a01',
      'gun_a02',
      'gun_05',
      'quincy_05',
      'warp_h2h_05',
      'warp_swd_05',
      'aura_swd_05',
      'aura_h2h_05',
    ]),
  );
  const [savedCombos, setSavedCombos] = useState<SavedCustomCombo[]>(() =>
    loadJsonStorage<SavedCustomCombo[]>('courtrig_combat_saved_combos', []),
  );
  const [builderSearch, setBuilderSearch] = useState('');

  // Streamlined Workspace Drawers & Focus Mode (both collapsed by default for >= 80% viewport!)
  const [focusMode, setFocusMode] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('combos');
  const [audioSectionOpen, setAudioSectionOpen] = useState(false);
  const [frameDataOpen, setFrameDataOpen] = useState(false);
  const [cameraMenuOpen, setCameraMenuOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [burstExportOpen, setBurstExportOpen] = useState(false);
  const [burstExportBusy, setBurstExportBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [cameraPreset, setCameraPreset] = useState<CombatCameraPresetId>('broadcast');
  const [cameraResetNonce, setCameraResetNonce] = useState(0);

  const [comboHud, setComboHud] = useState<{
    hits: number;
    tag: string;
    isFinisher: boolean;
    visible: boolean;
  }>({ hits: 0, tag: '', isFinisher: false, visible: false });
  const comboResetTimerRef = useRef<number | null>(null);

  const [telemetry, setTelemetry] = useState<CombatLiveTelemetry>({
    activeTrackIndex: 0,
    clipName: 'Gunslinger_Acro_01_InvertedHandstandSalvo',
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
    const t = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Burst Zone 2.0: 2-frame sakuga impact flash trigger
  useEffect(() => {
    if (burstHud.impactFlashNonce <= 0) return;
    setBurstFlashTone(burstHud.impactFlashTone);
    const dur = burstHud.impactFlashTone === 'finisher' ? 160 : 95;
    const t = window.setTimeout(() => setBurstFlashTone(null), dur);
    return () => window.clearTimeout(t);
  }, [burstHud.impactFlashNonce, burstHud.impactFlashTone]);

  // Burst Zone 2.0: Perfect Clash golden callout popup
  useEffect(() => {
    if (burstHud.lastPerfectNonce <= 0 || !burstHud.lastPerfectLabel) return;
    setBurstPerfectPopup({ nonce: burstHud.lastPerfectNonce, label: burstHud.lastPerfectLabel });
    const t = window.setTimeout(() => setBurstPerfectPopup(null), 880);
    return () => window.clearTimeout(t);
  }, [burstHud.lastPerfectNonce, burstHud.lastPerfectLabel]);

  // Burst Zone 2.0: Track QTE win streak cleanly on finisher transition
  useEffect(() => {
    const prev = lastTrackedWinnerPhaseRef.current;
    lastTrackedWinnerPhaseRef.current = burstHud.phase;
    if (burstPlayMode === 'qte' && prev !== 'finisher' && burstHud.phase === 'finisher' && burstHud.winner) {
      setBurstWinStreak((s) => (burstHud.winner === 'hero' ? s + 1 : 0));
    }
  }, [burstHud.phase, burstHud.winner, burstPlayMode]);

  useEffect(() => {
    saveJsonStorage('courtrig_combat_continuity_mode', continuityMode);
  }, [continuityMode]);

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

  useEffect(() => {
    const unlock = () => combatAudioEngine.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Solved tracks, audits & lookup maps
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
    const q = searchQuery.trim().toLowerCase();
    return allPoseSpecs.filter((p) => {
      if (poseCategoryFilter !== 'all' && p.category !== poseCategoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.tagline.toLowerCase().includes(q) ||
        p.categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [allPoseSpecs, poseCategoryFilter, searchQuery]);

  const activeSequenceClipIds = useMemo<string[]>(() => {
    if (playingCustomCombo && customComboIds.length > 0) return customComboIds;
    if (activeChainId) {
      const preset = COMBAT_CHAIN_PRESETS.find((p) => p.id === activeChainId);
      if (preset) return preset.clipIds;
    }
    return [activeClipId];
  }, [playingCustomCombo, customComboIds, activeChainId, activeClipId]);

  const activeTracks = useMemo<CombatSolvedTrack[]>(() => {
    if (activePoseTrack) return [activePoseTrack];
    return activeSequenceClipIds
      .map((id) => solvedTrackMap.get(id))
      .filter((t): t is CombatSolvedTrack => Boolean(t));
  }, [activePoseTrack, activeSequenceClipIds, solvedTrackMap]);

  const continuityPlan = useMemo(
    () => computeComboContinuityPlan(activeTracks, continuityMode),
    [activeTracks, continuityMode],
  );

  const safeTrackIndex = Math.max(0, Math.min(activeTracks.length - 1, activeTrackIndex));
  const currentTrack = activeTracks[safeTrackIndex] ?? solvedTrackMap.get('gun_a01')!;
  const currentClip = currentTrack.clip;
  const currentAudit = auditMap.get(currentClip.id);
  const activeChainPreset = useMemo(
    () => (activeChainId ? COMBAT_CHAIN_PRESETS.find((p) => p.id === activeChainId) ?? null : null),
    [activeChainId],
  );

  // Auto-sync equipped weapon prop to active sequence unless explicitly locked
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

  // Filtered library lists
  const visibleComboPresets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return COMBAT_CHAIN_PRESETS.filter((p) => {
      if (comboShelfFilter === 'featured' && !p.featured) return false;
      if (
        comboShelfFilter !== 'featured' &&
        comboShelfFilter !== 'all' &&
        p.styleType !== comboShelfFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.label.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        (p.tagline ?? '').toLowerCase().includes(q)
      );
    });
  }, [comboShelfFilter, searchQuery]);

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const filteredPlaybookClips = useMemo(() => {
    const base = getCombatClipsByCategory(categoryFilter);
    const q = searchQuery.trim().toLowerCase();
    return base.filter((clip) => {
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
  }, [categoryFilter, roleFilter, favoriteSet, searchQuery]);

  const customComboClips = useMemo(
    () =>
      customComboIds
        .map((id) => clipMap.get(id))
        .filter((c): c is CombatClipSpec => Boolean(c)),
    [customComboIds, clipMap],
  );

  const builderPaletteClips = useMemo(() => {
    const q = builderSearch.trim().toLowerCase();
    return COMBAT_CLIPS.filter((c) => {
      if (c.isLoop) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.shortTitle.toLowerCase().includes(q) ||
        c.categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [builderSearch]);

  // Unified Weapon Class Selector handler — switches weapon class AND loads its signature combo cleanly
  const handleSelectWeaponClass = useCallback((nextClass: RandomizerWeaponClass) => {
    setWeaponClass(nextClass);
    const showcaseId = DEFAULT_SHOWCASE_BY_CLASS[nextClass];
    setActivePoseId(null);
    setPlayingCustomCombo(false);
    setRandomComboMeta(null);
    setActiveChainId(showcaseId);
    setActiveTrackIndex(0);
    setCurrentFrame(0);
    setIsPlaying(true);
    setViewportOptions((prev) => ({
      ...prev,
      showPistols: nextClass === 'pistols',
      showBow: nextClass === 'bow',
      showSword: nextClass === 'sword',
      swordLocked: false,
    }));
  }, []);

  // 1-Click Coherent Combo Randomizer (respects active Weapon Class & Continuity Mode!)
  const handleRandomizeCombo = useCallback(
    (overrideClass?: RandomizerWeaponClass, overrideLength?: 4 | 5) => {
      const targetClass = overrideClass ?? weaponClass;
      const targetLen = overrideLength ?? randomizerLength;
      if (overrideClass) setWeaponClass(overrideClass);
      const res = generateCoherentRandomCombo(
        COMBAT_CLIPS,
        targetClass,
        targetLen,
        customComboIds,
        continuityMode,
      );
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
        RANDOMIZER_WEAPON_CLASSES.find((w) => w.id === targetClass)?.shortLabel ?? targetClass;
      const modeLabel =
        CONTINUITY_OPTIONS.find((m) => m.id === continuityMode)?.label ?? continuityMode;
      showToast(`${res.title} · ${classLabel} · ${res.clips.length} moves (${modeLabel})`);
    },
    [weaponClass, randomizerLength, customComboIds, continuityMode, showToast],
  );

  const selectSingleClip = useCallback((clipId: string) => {
    const clip = COMBAT_CLIPS.find((c) => c.id === clipId);
    if (clip) {
      const cls: RandomizerWeaponClass =
        clip.weaponMode === 'dualPistols' || clip.category === 'gunslinger'
          ? 'pistols'
          : clip.weaponMode === 'reishiBow' || clip.category === 'quincy'
            ? 'bow'
            : clip.weaponMode === 'katana' || clip.category === 'soulreaper'
              ? 'sword'
              : 'h2h';
      setWeaponClass(cls);
    }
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
    const preset = COMBAT_CHAIN_PRESETS.find((p) => p.id === presetId);
    if (preset?.styleType) {
      setWeaponClass(preset.styleType);
    }
    setActivePoseId(null);
    setPlayingCustomCombo(false);
    setRandomComboMeta(null);
    setActiveChainId(presetId);
    setActiveTrackIndex(0);
    setCurrentFrame(0);
    setIsPlaying(true);
  }, []);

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
      showToast('Play or scrub any attack move first to capture a new pose frame.');
      return;
    }
    const frameInt = Math.max(
      0,
      Math.min(currentTrack.effectiveTotalFrames, Math.round(currentFrame)),
    );
    const wMode: SavedCustomPose['weaponMode'] = viewportOptions.showPistols
      ? 'dualPistols'
      : viewportOptions.showBow
        ? 'reishiBow'
        : viewportOptions.showSword
          ? 'katana'
          : 'unarmed';
    const entry: SavedCustomPose = {
      id: `pose_cap_${Date.now()}`,
      name: `${cleanMoveName(currentClip.shortTitle)} (f${frameInt})`,
      sourceClipId: currentClip.id,
      sourceFrame: frameInt,
      weaponMode: wMode,
      tagline: `Captured from ${cleanMoveName(currentClip.title)} at frame ${frameInt}.`,
    };
    setSavedCustomPoses((prev) => {
      const next = [entry, ...prev].slice(0, 16);
      saveJsonStorage('courtrig_combat_saved_poses', next);
      return next;
    });
    setPoseCategoryFilter('custom');
    setLibraryTab('poses');
    setLibraryOpen(true);
    showToast(`Captured pose "${entry.name}" to Pose Library.`);
  }, [activePoseSpec, currentClip, currentFrame, currentTrack.effectiveTotalFrames, viewportOptions, showToast]);

  const handleDeleteCustomPose = useCallback(
    (poseId: string) => {
      setSavedCustomPoses((prev) => {
        const next = prev.filter((p) => p.id !== poseId);
        saveJsonStorage('courtrig_combat_saved_poses', next);
        return next;
      });
      if (activePoseId === poseId) setActivePoseId(null);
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
      showToast(`Exported ${filename} (${tracks.length} poses).`);
    },
    [solvedTrackMap, tuning, showToast],
  );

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
    const label = `${cleanMoveName(firstClip?.shortTitle ?? 'Custom')} ×${customComboIds.length}`;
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
    showToast(`Saved "${label}" to combo slots.`);
  }, [customComboIds, clipMap, showToast]);

  const handleDeleteSavedCombo = useCallback((slotId: string) => {
    setSavedCombos((prev) => {
      const next = prev.filter((s) => s.id !== slotId);
      saveJsonStorage('courtrig_combat_saved_combos', next);
      return next;
    });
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

  const handleExportCustomComboZip = useCallback(() => {
    if (customComboClips.length === 0) return;
    const stanceTag = tuning.mirror ? 'Southpaw' : 'Orthodox';
    const zip = buildShonenCombatZip(
      customComboClips,
      COMBAT_CLIPS,
      tuning,
      `Custom Combo (${customComboClips.length} hits)`,
      `CustomCombo_${customComboClips.length}Hits`,
      continuityMode,
    );
    const name = `CourtRig_ShonenCombat_CustomCombo_${customComboClips.length}Hits_${stanceTag}_60fps.zip`;
    triggerFileDownload(zip, name, 'application/zip');
    showToast(`Exported ${name} (${customComboClips.length} moves).`);
  }, [customComboClips, tuning, continuityMode, showToast]);

  const activeBurstMatchup = useMemo(
    () => getBurstZoneMatchup(burstWeaponA, burstWeaponB),
    [burstWeaponA, burstWeaponB],
  );

  const handleRandomizeBurstMatchup = useCallback(() => {
    const classes: RandomizerWeaponClass[] = ['h2h', 'sword', 'bow', 'pistols'];
    let nextA = classes[Math.floor(Math.random() * classes.length)];
    let nextB = classes[Math.floor(Math.random() * classes.length)];
    let guard = 0;
    while (nextA === burstWeaponA && nextB === burstWeaponB && guard < 12) {
      nextA = classes[Math.floor(Math.random() * classes.length)];
      nextB = classes[Math.floor(Math.random() * classes.length)];
      guard++;
    }
    setBurstWeaponA(nextA);
    setBurstWeaponB(nextB);
    setBurstRestartNonce((n) => n + 1);
    setIsPlaying(true);
    const m = getBurstZoneMatchup(nextA, nextB);
    showToast(`Burst Zone · ${m.title}`);
  }, [burstWeaponA, burstWeaponB, showToast]);

  const handleExportBurstDuelZip = useCallback(() => {
    setBurstExportBusy(true);
    window.setTimeout(() => {
      try {
        const m = activeBurstMatchup;
        const stanceTag = tuning.mirror ? 'Southpaw' : 'Orthodox';
        const { blob, clipCount } = buildBurstZoneUnityZip(
          m,
          solvedTrackMap,
          COMBAT_CLIPS,
          tuning,
        );
        const filename = `CourtRig_BurstZone_1to1_${m.id}_${stanceTag}_Unity6.zip`;
        triggerFileDownload(blob, filename, 'application/zip');
        setBurstExportOpen(false);
        showToast(
          `Exported 1:1 Unity Burst Zone Pack (${clipCount} baked Hero/Rival & KO clips + C# Director).`,
        );
      } finally {
        setBurstExportBusy(false);
      }
    }, 20);
  }, [activeBurstMatchup, solvedTrackMap, tuning, showToast]);

  const handleExportAllBurstMatchupsZip = useCallback(() => {
    setBurstExportBusy(true);
    window.setTimeout(() => {
      try {
        const stanceTag = tuning.mirror ? 'Southpaw' : 'Orthodox';
        const { blob, clipCount, matchupCount } = buildAllBurstZoneMatchupsUnityZip(
          solvedTrackMap,
          COMBAT_CLIPS,
          tuning,
        );
        const filename = `CourtRig_BurstZone_All${matchupCount}Matchups_${stanceTag}_Unity6.zip`;
        triggerFileDownload(blob, filename, 'application/zip');
        setBurstExportOpen(false);
        showToast(
          `Exported ALL ${matchupCount} Burst Zone Matchups (${clipCount} baked clips + Unity 6 C# suite).`,
        );
      } finally {
        setBurstExportBusy(false);
      }
    }, 20);
  }, [solvedTrackMap, tuning, showToast]);

  const handleExportBurstRawClipsZip = useCallback(() => {
    const m = activeBurstMatchup;
    const seen = new Set<string>();
    const duelClips: CombatClipSpec[] = [];
    const pushClip = (id: string, w: RandomizerWeaponClass) => {
      const c = resolveMatchupClip(COMBAT_CLIPS, id, w);
      if (!seen.has(c.id)) {
        seen.add(c.id);
        duelClips.push(c);
      }
    };
    pushClip(m.introClipIds[0], m.weaponA);
    pushClip(m.introClipIds[1], m.weaponB);
    for (const r of m.rounds) {
      pushClip(r.clipAId, m.weaponA);
      pushClip(r.clipBId, m.weaponB);
    }
    pushClip(m.finisherA.clipId, m.weaponA);
    pushClip(m.finisherB.clipId, m.weaponB);

    const stanceTag = tuning.mirror ? 'Southpaw' : 'Orthodox';
    const zip = buildShonenCombatZip(
      duelClips,
      COMBAT_CLIPS,
      tuning,
      `Burst Zone Raw Clips — ${m.title}`,
      `BurstZoneRaw_${m.id}`,
      continuityMode,
    );
    const filename = `CourtRig_BurstZoneRaw_${m.id}_${stanceTag}_60fps.zip`;
    triggerFileDownload(zip, filename, 'application/zip');
    setBurstExportOpen(false);
    showToast(`Exported ${filename} (${duelClips.length} individual source clips).`);
  }, [activeBurstMatchup, tuning, continuityMode, showToast]);

  const handleTriggerBurstMash = useCallback(() => {
    combatAudioEngine.unlock();
    setBurstMashNonce((n) => n + 1);
  }, []);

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
      }, 2200);
    },
    [],
  );

  // Preserve ALL keyboard shortcuts + new F (Focus Mode) & I (Inspector)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (exportOpen || burstExportOpen) {
        if (e.key === 'Escape') {
          setExportOpen(false);
          setBurstExportOpen(false);
        }
        return;
      }
      if (e.key === 'Escape') {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (cameraMenuOpen) {
          setCameraMenuOpen(false);
          return;
        }
        if (focusMode) {
          setFocusMode(false);
          return;
        }
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (studioViewMode === 'burst') {
        if (
          burstPlayMode === 'qte' &&
          burstHud.phase === 'clash_duel' &&
          (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyK' || e.code === 'Enter')
        ) {
          e.preventDefault();
          if (!e.repeat) handleTriggerBurstMash();
          return;
        }
        if (e.code === 'Space') {
          e.preventDefault();
          setIsPlaying((p) => !p);
        } else if (e.code === 'KeyR') {
          e.preventDefault();
          handleRandomizeBurstMatchup();
        } else if (e.code === 'KeyF') {
          e.preventDefault();
          setFocusMode((f) => !f);
        } else if (e.code === 'KeyM') {
          e.preventDefault();
          setSfxConfig((prev) => ({ ...prev, enabled: !prev.enabled }));
        } else if (e.code === 'KeyO') {
          e.preventDefault();
          setViewportOptions((prev) => ({ ...prev, autoOrbit: !prev.autoOrbit }));
        } else if (e.key === '?') {
          e.preventDefault();
          setShortcutsOpen((o) => !o);
        }
        return;
      }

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
      } else if (e.code === 'KeyF') {
        e.preventDefault();
        setFocusMode((f) => !f);
      } else if (e.code === 'KeyH') {
        e.preventDefault();
        setFocusMode(false);
        setLibraryOpen((o) => !o);
      } else if (e.code === 'KeyI') {
        e.preventDefault();
        setFocusMode(false);
        setInspectorOpen((o) => !o);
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
            showSword: nextPistols ? false : prev.showSword,
            showBow: nextPistols ? false : prev.showBow,
            swordLocked: true,
          };
        });
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        setSfxConfig((prev) => ({ ...prev, enabled: !prev.enabled }));
      } else if (e.code === 'KeyO') {
        e.preventDefault();
        setViewportOptions((prev) => ({ ...prev, autoOrbit: !prev.autoOrbit }));
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((o) => !o);
      } else if (e.key >= '1' && e.key <= '5') {
        const idx = Number(e.key) - 1;
        const cam = CAMERA_OPTIONS[idx];
        if (cam) {
          setCameraPreset(cam.id);
          setCameraResetNonce((n) => n + 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    studioViewMode,
    burstPlayMode,
    burstHud.phase,
    handleTriggerBurstMash,
    handleRandomizeBurstMatchup,
    exportOpen,
    burstExportOpen,
    shortcutsOpen,
    cameraMenuOpen,
    focusMode,
    handleStepFrame,
    handleScrubFrame,
    handleRandomizeCombo,
    currentTrack,
    currentClip.isLoop,
  ]);

  // Derived display metadata
  const activeTitle = activePoseSpec
    ? activePoseSpec.name
    : randomComboMeta && playingCustomCombo
      ? randomComboMeta.title
      : playingCustomCombo
        ? `Custom Sequence (${customComboIds.length} Moves)`
        : activeChainPreset
          ? activeChainPreset.label
          : cleanMoveName(currentClip.title);

  const activeWeaponLabel =
    RANDOMIZER_WEAPON_CLASSES.find((w) => w.id === weaponClass)?.shortLabel ?? 'Combat';
  const activeContinuityLabel =
    CONTINUITY_OPTIONS.find((m) => m.id === continuityMode)?.label ?? 'Adaptive';
  const activeCamLabel =
    CAMERA_OPTIONS.find((c) => c.id === cameraPreset)?.label ?? 'Hero 3/4';

  const currentTrackPlan = continuityPlan.tracks[safeTrackIndex];
  const totalF = Math.max(1, currentTrack.effectiveTotalFrames);
  const clampedFrameInt = Math.max(0, Math.min(totalF, Math.round(currentFrame)));
  const currentSec = (clampedFrameInt / 60).toFixed(2);
  const totalSec = (totalF / 60).toFixed(2);
  const progressPct = (clampedFrameInt / totalF) * 100;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0B0D14] text-slate-100 select-none">
      {/* 1. CLEAN SINGLE-ROW TOP HEADER (Hidden in Focus Mode) */}
      {!focusMode && (
        <header className="z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[#24293A] bg-[#11141E] px-4">
          {/* Zone 1: Brand + Mode Switcher + Studio View Toggle */}
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-orange-500 to-rose-600 text-slate-950">
                <Swords className="h-4 w-4 stroke-[2.4]" />
              </div>
              <span className="font-display text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap">
                CourtRig
              </span>
            </div>
            <div className="hidden xl:block">{modeSwitcher}</div>
            <div
              role="tablist"
              aria-label="Combat Mode"
              className="flex items-center rounded-lg border border-[#24293A] bg-[#0B0D14] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={studioViewMode === 'combo'}
                onClick={() => setStudioViewMode('combo')}
                className={`rounded-md px-2.5 py-1 text-[13px] font-semibold transition-colors whitespace-nowrap ${
                  studioViewMode === 'combo'
                    ? 'bg-[#1D2233] text-orange-400'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Combo Studio
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={studioViewMode === 'burst'}
                onClick={() => {
                  setStudioViewMode('burst');
                  setInspectorOpen(false);
                  setLibraryOpen(false);
                  setIsPlaying(true);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px] font-semibold transition-colors whitespace-nowrap ${
                  studioViewMode === 'burst'
                    ? 'bg-gradient-to-r from-orange-500/25 to-rose-500/25 text-orange-300'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Flame className="h-3.5 w-3.5 text-rose-400" />
                <span>Burst Zone</span>
              </button>
            </div>
          </div>

          {/* Zone 2: Weapon Class Selector (Combo) OR Hero vs Rival Matchup Controls (Burst Zone) */}
          {studioViewMode === 'combo' ? (
            <div className="flex items-center gap-2 min-w-0">
              <div
                role="radiogroup"
                aria-label="Weapon Class"
                className="flex items-center rounded-lg border border-[#24293A] bg-[#0B0D14] p-1"
              >
                {RANDOMIZER_WEAPON_CLASSES.map((wc) => {
                  const active = weaponClass === wc.id;
                  return (
                    <button
                      key={wc.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => handleSelectWeaponClass(wc.id)}
                      className={`rounded-md px-3 py-1 text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#1D2233] text-orange-400'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {wc.shortLabel}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => handleRandomizeCombo()}
                title="Randomize Combo for active weapon class (R)"
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-orange-500 px-3.5 text-[13px] font-bold text-slate-950 transition-colors hover:bg-orange-400 whitespace-nowrap shrink-0"
              >
                <Shuffle className="h-4 w-4 shrink-0" />
                <span>Randomize</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex items-center gap-1.5 rounded-lg border border-[#24293A] bg-[#0B0D14] px-2 py-1">
                <span className="text-xs font-bold uppercase tracking-wider text-orange-400">
                  Hero
                </span>
                <select
                  value={burstWeaponA}
                  onChange={(e) => {
                    setBurstWeaponA(e.target.value as RandomizerWeaponClass);
                    setBurstRestartNonce((n) => n + 1);
                    setIsPlaying(true);
                  }}
                  aria-label="Hero weapon class"
                  className="rounded-md bg-[#171B28] px-2 py-1 text-[13px] font-semibold text-slate-100 focus:outline-none"
                >
                  {RANDOMIZER_WEAPON_CLASSES.map((wc) => (
                    <option key={wc.id} value={wc.id}>
                      {wc.shortLabel}
                    </option>
                  ))}
                </select>
                <span className="px-1 text-xs font-black italic text-slate-500">VS</span>
                <span className="text-xs font-bold uppercase tracking-wider text-rose-400">
                  Rival
                </span>
                <select
                  value={burstWeaponB}
                  onChange={(e) => {
                    setBurstWeaponB(e.target.value as RandomizerWeaponClass);
                    setBurstRestartNonce((n) => n + 1);
                    setIsPlaying(true);
                  }}
                  aria-label="Rival weapon class"
                  className="rounded-md bg-[#171B28] px-2 py-1 text-[13px] font-semibold text-slate-100 focus:outline-none"
                >
                  {RANDOMIZER_WEAPON_CLASSES.map((wc) => (
                    <option key={wc.id} value={wc.id}>
                      {wc.shortLabel}
                    </option>
                  ))}
                </select>
              </div>

              <div className="hidden lg:flex items-center rounded-lg border border-[#24293A] bg-[#0B0D14] p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setBurstPlayMode('showcase');
                    setIsPlaying(true);
                  }}
                  className={`rounded-md px-2.5 py-1 text-[13px] font-semibold transition-colors whitespace-nowrap ${
                    burstPlayMode === 'showcase'
                      ? 'bg-[#1D2233] text-orange-400'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Auto Duel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBurstPlayMode('qte');
                    setBurstRestartNonce((n) => n + 1);
                    setIsPlaying(true);
                  }}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[13px] font-semibold transition-colors whitespace-nowrap ${
                    burstPlayMode === 'qte'
                      ? 'bg-rose-500 text-white'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <Gamepad2 className="h-3.5 w-3.5" />
                  <span>Play QTE</span>
                </button>
              </div>

              <button
                type="button"
                onClick={handleRandomizeBurstMatchup}
                title="Randomize Hero vs Rival Matchup (R)"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-orange-500 px-3 text-[13px] font-bold text-slate-950 transition-colors hover:bg-orange-400 whitespace-nowrap shrink-0"
              >
                <Shuffle className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Random</span>
              </button>
            </div>
          )}

          {/* Zone 3: Collapsible Panel Toggles + Focus Mode + Export CTA */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setFocusMode(true)}
              title="Focus Mode — hide chrome for maximum viewport (F)"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#24293A] bg-[#171B28] px-3 text-[13px] font-medium text-slate-200 transition-colors hover:border-slate-500 hover:text-white whitespace-nowrap shrink-0"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Focus</span>
            </button>

            {studioViewMode === 'combo' && (
              <>
                <button
                  type="button"
                  onClick={() => setLibraryOpen((o) => !o)}
                  title="Expand or collapse Move Library (H)"
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    libraryOpen
                      ? 'border-orange-500/60 bg-orange-500/15 text-orange-300'
                      : 'border-[#24293A] bg-[#171B28] text-slate-200 hover:border-slate-500 hover:text-white'
                  }`}
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Library</span>
                </button>

                <button
                  type="button"
                  onClick={() => setInspectorOpen((o) => !o)}
                  title="Open or close Settings Inspector (I)"
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    inspectorOpen
                      ? 'border-orange-500/60 bg-orange-500/15 text-orange-300'
                      : 'border-[#24293A] bg-[#171B28] text-slate-200 hover:border-slate-500 hover:text-white'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Settings</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() =>
                studioViewMode === 'burst' ? setBurstExportOpen(true) : setExportOpen(true)
              }
              title={
                studioViewMode === 'burst'
                  ? 'Export 1:1 Unity 6 Burst Zone Dual-Fighter Montage Pack'
                  : 'Export animations for Unity & Blender'
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gradient-to-r from-orange-500 to-rose-500 px-3.5 text-[13px] font-bold text-white transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export</span>
            </button>
          </div>
        </header>
      )}

      {/* 2. MAIN WORKSPACE: 3D VIEWPORT (>= 80% DEFAULT) + COLLAPSIBLE RIGHT INSPECTOR */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* 3D Canvas Stage */}
        <main className="relative h-full min-w-0 flex-1 overflow-hidden bg-[#0B0D14]">
          {studioViewMode === 'combo' ? (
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
              continuityMode={continuityMode}
              onFrameAdvance={handleFrameAdvance}
              onImpactHit={handleImpactHit}
            />
          ) : (
            <BurstZoneViewport3D
              matchup={activeBurstMatchup}
              solvedTrackMap={solvedTrackMap}
              allClips={COMBAT_CLIPS}
              playMode={burstPlayMode}
              qteDifficulty={burstQteDifficulty}
              cameraStyle={burstCameraStyle}
              showcaseWinnerMode={burstShowcaseWinner}
              isPlaying={isPlaying}
              playbackSpeed={playbackSpeed * tuning.attackSpeed}
              mirror={tuning.mirror}
              sfxConfig={sfxConfig}
              autoOrbit={viewportOptions.autoOrbit}
              restartNonce={burstRestartNonce}
              mashPulseNonce={burstMashNonce}
              onStateUpdate={setBurstHud}
            />
          )}

          {/* BURST ZONE 2.0 SAKUGA CINEMA & DBZ BUDOKAI CLASH HUD */}
          {studioViewMode === 'burst' && (
            <>
              {/* Subtle Radial Anime Speed-Lines Vignette (pointer-events-none, keeps center crystal clear!) */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-10 overflow-hidden transition-opacity duration-150"
                style={{
                  opacity:
                    burstHud.phase === 'ko_aura'
                      ? 0
                      : Math.min(0.68, burstHud.vortexIntensity * 0.52),
                }}
              >
                <svg
                  className="h-full w-full"
                  viewBox="0 0 1000 600"
                  preserveAspectRatio="none"
                >
                  <defs>
                    <radialGradient id="bzSpeedMask" cx="50%" cy="50%" r="54%">
                      <stop offset="48%" stopColor="black" />
                      <stop offset="100%" stopColor="white" />
                    </radialGradient>
                    <mask id="bzOuterRingMask">
                      <rect width="1000" height="600" fill="url(#bzSpeedMask)" />
                    </mask>
                  </defs>
                  <g mask="url(#bzOuterRingMask)" stroke="rgba(255,255,255,0.42)" strokeLinecap="round">
                    {Array.from({ length: 28 }).map((_, idx) => {
                      const angle = (idx / 28) * Math.PI * 2;
                      const x1 = 500 + Math.cos(angle) * 290;
                      const y1 = 300 + Math.sin(angle) * 185;
                      const x2 = 500 + Math.cos(angle) * 680;
                      const y2 = 300 + Math.sin(angle) * 440;
                      return (
                        <line
                          key={idx}
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          strokeWidth={idx % 3 === 0 ? 2.8 : 1.4}
                          stroke={
                            idx % 4 === 0
                              ? 'rgba(251,146,60,0.55)'
                              : idx % 4 === 2
                                ? 'rgba(251,113,133,0.55)'
                                : 'rgba(255,255,255,0.38)'
                          }
                        />
                      );
                    })}
                  </g>
                </svg>
              </div>

              {/* 2-Frame Sakuga Impact Flash Vignette */}
              <AnimatePresence>
                {burstFlashTone && (
                  <motion.div
                    key={burstHud.impactFlashNonce}
                    aria-hidden="true"
                    initial={{ opacity: burstFlashTone === 'finisher' ? 0.82 : 0.45 }}
                    animate={{ opacity: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: burstFlashTone === 'finisher' ? 0.18 : 0.11, ease: 'easeOut' }}
                    className="pointer-events-none absolute inset-0 z-20"
                    style={{
                      background:
                        burstFlashTone === 'finisher'
                          ? 'radial-gradient(circle at 50% 50%, rgba(255,255,255,0.92) 0%, rgba(249,115,22,0.42) 48%, rgba(10,12,20,0.6) 100%)'
                          : burstFlashTone === 'gold'
                            ? 'radial-gradient(circle at 50% 50%, rgba(254,240,138,0.68) 0%, rgba(250,204,21,0.22) 55%, transparent 100%)'
                            : burstFlashTone === 'hero'
                              ? 'radial-gradient(circle at 50% 50%, rgba(255,237,213,0.4) 0%, rgba(249,115,22,0.18) 55%, transparent 100%)'
                              : 'radial-gradient(circle at 50% 50%, rgba(255,228,230,0.4) 0%, rgba(244,63,94,0.18) 55%, transparent 100%)',
                    }}
                  />
                )}
              </AnimatePresence>

              {/* Cinematic Anime Letterbox Bars (slide in during intro_clash & finisher!) */}
              <motion.div
                aria-hidden="true"
                initial={false}
                animate={{
                  y: burstHud.phase === 'intro_clash' || burstHud.phase === 'finisher' ? 0 : -44,
                }}
                transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                className="pointer-events-none absolute inset-x-0 top-0 z-10 h-9 bg-black/90"
              />
              <motion.div
                aria-hidden="true"
                initial={false}
                animate={{
                  y: burstHud.phase === 'intro_clash' || burstHud.phase === 'finisher' ? 0 : 44,
                }}
                transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-9 bg-black/90"
              />

              {/* Top-Center Clash Gauge & Choreography Beat Strip */}
              {!focusMode && (
                <div className="pointer-events-none absolute left-1/2 top-4 z-20 w-[min(560px,calc(100%-190px))] -translate-x-1/2">
                  <div className="rounded-xl border border-[#24293A] bg-[#11141E]/95 px-4 py-2.5 shadow-2xl">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate text-[15px] font-bold tracking-tight text-slate-50">
                          {activeBurstMatchup.title}
                        </div>
                        <div className="flex items-center gap-2 truncate text-[13px] text-orange-300">
                          <span className="truncate">
                            {burstHud.phase === 'clash_duel'
                              ? `Exchange ${burstHud.roundIndex + 1}/${burstHud.totalRounds} · ${burstHud.roundLabel}`
                              : burstHud.roundLabel}
                          </span>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-mono-tabular text-xs font-bold uppercase tracking-wider">
                          <span className="text-orange-400">
                            {RANDOMIZER_WEAPON_CLASSES.find((w) => w.id === burstWeaponA)?.shortLabel}
                          </span>
                          <span className="mx-1.5 text-slate-500">vs</span>
                          <span className="text-rose-400">
                            {RANDOMIZER_WEAPON_CLASSES.find((w) => w.id === burstWeaponB)?.shortLabel}
                          </span>
                        </div>
                        {/* 4-Round Exchange Pips */}
                        <div className="mt-1 flex items-center justify-end gap-1">
                          {Array.from({ length: burstHud.totalRounds }).map((_, idx) => {
                            const active =
                              burstHud.phase === 'finisher' ||
                              burstHud.phase === 'ko_aura' ||
                              (burstHud.phase === 'clash_duel' && idx <= burstHud.roundIndex);
                            const current = burstHud.phase === 'clash_duel' && idx === burstHud.roundIndex;
                            return (
                              <span
                                key={idx}
                                className={`h-1.5 rounded-full transition-all duration-150 ${
                                  current
                                    ? 'w-5 bg-orange-400 shadow-[0_0_8px_rgba(251,146,60,0.85)]'
                                    : active
                                      ? 'w-3 bg-orange-500/70'
                                      : 'w-2.5 bg-[#262C3F]'
                                }`}
                              />
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Tug-of-War Clash Bar */}
                    <div className="relative mt-2 h-3 w-full overflow-hidden rounded-full border border-[#2D344A] bg-[#0B0D14]">
                      <div
                        className="absolute inset-y-0 left-0 bg-gradient-to-r from-orange-600 via-orange-400 to-amber-300 transition-[width] duration-75"
                        style={{ width: `${Math.max(4, Math.min(96, 50 + burstHud.tugGauge * 0.5))}%` }}
                      />
                      <div
                        className="absolute inset-y-0 right-0 bg-gradient-to-l from-rose-600 via-rose-500 to-pink-400 transition-[width] duration-75"
                        style={{ width: `${Math.max(4, Math.min(96, 50 - burstHud.tugGauge * 0.5))}%` }}
                      />
                      {/* Center 50/50 notch */}
                      <div className="absolute inset-y-0 left-1/2 w-[1px] -translate-x-1/2 bg-white/25" />
                      {/* Glowing Clash Center Spark Divider */}
                      <div
                        className="absolute top-1/2 h-5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_12px_#fff]"
                        style={{ left: `${Math.max(4, Math.min(96, 50 + burstHud.tugGauge * 0.5))}%` }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Live Floating Clash Hit Counter (Right Edge) */}
              {!focusMode &&
                burstHud.clashHitCount > 0 &&
                (burstHud.phase === 'clash_duel' || burstHud.phase === 'finisher') && (
                  <motion.div
                    key={burstHud.clashHitCount}
                    initial={{ scale: 1.24, x: 6 }}
                    animate={{ scale: 1, x: 0 }}
                    transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                    className="pointer-events-none absolute right-6 top-1/2 z-20 -translate-y-1/2 text-right"
                  >
                    <div
                      className={`font-display text-5xl font-black italic leading-none tracking-tight drop-shadow-[0_4px_18px_rgba(0,0,0,0.85)] ${
                        burstHud.phase === 'finisher'
                          ? burstHud.winner === 'rival'
                            ? 'text-rose-400'
                            : 'text-amber-300'
                          : burstHud.tugGauge >= 0
                            ? 'text-orange-400'
                            : 'text-rose-400'
                      }`}
                    >
                      {burstHud.clashHitCount}
                    </div>
                    <div className="mt-0.5 text-xs font-extrabold uppercase tracking-[0.22em] text-slate-200">
                      CLASHES
                    </div>
                    {burstPlayMode === 'qte' && burstHud.perfectClashCount > 0 && (
                      <div className="mt-1 font-mono-tabular text-xs font-bold uppercase tracking-wider text-amber-300">
                        PERFECT ×{burstHud.perfectClashCount}
                      </div>
                    )}
                  </motion.div>
                )}

              {/* Floating Perfect Clash Gold Callout Popup */}
              <AnimatePresence>
                {burstPerfectPopup && (
                  <motion.div
                    key={burstPerfectPopup.nonce}
                    initial={{ opacity: 0, y: 18, scale: 0.78 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -22, scale: 1.06 }}
                    transition={{ type: 'spring', stiffness: 480, damping: 26 }}
                    className="pointer-events-none absolute left-1/2 top-[28%] z-30 -translate-x-1/2 text-center"
                  >
                    <div className="rounded-lg border border-amber-300/70 bg-amber-500/20 px-4 py-1.5 font-display text-lg font-black italic tracking-wide text-amber-200 shadow-[0_0_28px_rgba(250,204,21,0.5)] backdrop-blur-sm">
                      {burstPerfectPopup.label}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Intro Clash Impact Callout (Framer Motion Slash-In) */}
              <AnimatePresence>
                {burstHud.phase === 'intro_clash' && (
                  <motion.div
                    initial={{ opacity: 0, scale: 1.45, skewX: -12 }}
                    animate={{ opacity: 1, scale: 1, skewX: -4 }}
                    exit={{ opacity: 0, scale: 0.85 }}
                    transition={{ type: 'spring', stiffness: 440, damping: 26 }}
                    className="pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 text-center"
                  >
                    <div className="font-display text-5xl font-black italic tracking-tight text-white drop-shadow-[0_4px_28px_rgba(249,115,22,0.92)] sm:text-6xl">
                      BURST ZONE!
                    </div>
                    <div className="mt-1.5 text-[14px] font-bold uppercase tracking-[0.22em] text-orange-300 drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
                      {burstPlayMode === 'qte'
                        ? 'Mash [SPACE / J / K] · Time Hitstop for Perfect Clash!'
                        : activeBurstMatchup.subtitle}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Dramatic Finisher Technique Cut-In Banner */}
              <AnimatePresence>
                {burstHud.phase === 'finisher' && burstHud.winner && (
                  <motion.div
                    initial={{ opacity: 0, x: burstHud.winner === 'hero' ? -60 : 60, scale: 0.94 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 14 }}
                    transition={{ type: 'spring', stiffness: 380, damping: 28 }}
                    className="pointer-events-none absolute bottom-12 left-1/2 z-20 w-[min(520px,90%)] -translate-x-1/2 text-center"
                  >
                    <div
                      className={`inline-block rounded-lg border px-5 py-2 backdrop-blur-md shadow-2xl ${
                        burstHud.winner === 'hero'
                          ? 'border-orange-400/60 bg-[#14111A]/85'
                          : 'border-rose-400/60 bg-[#18101A]/85'
                      }`}
                    >
                      <div className="flex items-center justify-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.24em]">
                        <span className={burstHud.winner === 'hero' ? 'text-orange-400' : 'text-rose-400'}>
                          {burstHud.winner === 'hero' ? 'HERO FINISHER' : 'RIVAL FINISHER'}
                        </span>
                        {burstHud.inSlowMo && (
                          <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950">
                            SHATTER IMPACT
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 font-display text-2xl font-black italic tracking-tight text-white sm:text-3xl">
                        {burstHud.finisherTitle}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Playable QTE Mash Trigger with Golden Perfect-Clash Counter Window! */}
              {burstPlayMode === 'qte' && burstHud.phase === 'clash_duel' && (
                <div className="absolute bottom-6 left-1/2 z-30 -translate-x-1/2">
                  <motion.button
                    type="button"
                    onClick={handleTriggerBurstMash}
                    whileTap={{ scale: 0.93 }}
                    animate={{
                      scale: burstHud.inPerfectWindow ? [1, 1.06, 1] : 1,
                    }}
                    transition={{ duration: 0.22 }}
                    className={`inline-flex items-center gap-2.5 rounded-xl border-2 px-6 py-3 font-display text-base font-black tracking-wide transition-colors ${
                      burstHud.inPerfectWindow
                        ? 'border-amber-200 bg-gradient-to-r from-amber-400 via-yellow-300 to-orange-400 text-slate-950 shadow-[0_0_38px_rgba(250,204,21,0.85)]'
                        : 'border-orange-300 bg-gradient-to-r from-orange-500 to-rose-500 text-white shadow-[0_0_30px_rgba(249,115,22,0.55)]'
                    }`}
                  >
                    <Zap className="h-5 w-5 fill-current" />
                    <span>
                      {burstHud.inPerfectWindow
                        ? 'PERFECT WINDOW — STRIKE NOW!'
                        : 'MASH [SPACE / CLICK] TO CLASH!'}
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 font-mono-tabular text-sm ${
                        burstHud.inPerfectWindow
                          ? 'bg-slate-950/20 text-slate-950'
                          : 'bg-black/35 text-white'
                      }`}
                    >
                      {burstHud.mashCount}
                    </span>
                    {burstHud.peakCps > 0 && (
                      <span
                        className={`hidden sm:inline rounded-md px-2 py-0.5 font-mono-tabular text-xs font-bold ${
                          burstHud.inPerfectWindow
                            ? 'bg-slate-950/15 text-slate-950'
                            : 'bg-black/25 text-orange-100'
                        }`}
                      >
                        {burstHud.peakCps.toFixed(1)}/s
                      </span>
                    )}
                  </motion.button>
                </div>
              )}

              {/* Winner Aura Banner with Anime Rank Grade & Instant Rematch Controls */}
              <AnimatePresence>
                {burstHud.phase === 'ko_aura' && burstHud.winner && (
                  <motion.div
                    initial={{ opacity: 0, y: 24, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 16 }}
                    transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                    className="absolute bottom-6 left-1/2 z-30 w-[min(500px,92%)] -translate-x-1/2 rounded-xl border border-[#2D344A] bg-[#11141E]/95 p-4 shadow-2xl"
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0 text-left">
                        <div
                          className={`font-display text-2xl font-black italic tracking-tight ${
                            burstHud.winner === 'hero' ? 'text-orange-400' : 'text-rose-400'
                          }`}
                        >
                          {burstHud.winner === 'hero' ? 'HERO VICTORY' : 'RIVAL VICTORY'}
                        </div>
                        <div className="truncate text-[14px] font-bold text-slate-100">
                          {burstHud.finisherTitle}
                        </div>
                        <p className="mt-0.5 text-[13px] text-slate-400">{burstHud.finisherTagline}</p>
                      </div>

                      {/* Shonen Arcade Rank Badge */}
                      <div className="flex shrink-0 flex-col items-center justify-center rounded-xl border border-[#2D344A] bg-[#0B0D14] px-3.5 py-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                          Rank
                        </span>
                        <span
                          className={`font-display text-3xl font-black italic leading-none ${
                            burstHud.grade === 'S+'
                              ? 'text-amber-300 drop-shadow-[0_0_12px_rgba(250,204,21,0.75)]'
                              : burstHud.grade === 'S'
                                ? 'text-orange-400'
                                : burstHud.grade === 'A'
                                  ? 'text-sky-400'
                                  : 'text-slate-300'
                          }`}
                        >
                          {burstHud.grade}
                        </span>
                      </div>
                    </div>

                    {/* Compact Clash Performance Strip */}
                    <div className="mt-3 flex flex-wrap items-center gap-3 border-y border-[#24293A] py-2 font-mono-tabular text-xs text-slate-300">
                      <span>
                        <strong className="text-slate-100">{burstHud.clashHitCount}</strong> Clashes
                      </span>
                      {burstPlayMode === 'qte' && (
                        <>
                          <span className="text-slate-600">·</span>
                          <span>
                            <strong className="text-amber-300">{burstHud.perfectClashCount}</strong> Perfects
                          </span>
                          <span className="text-slate-600">·</span>
                          <span>
                            <strong className="text-orange-300">{burstHud.peakCps.toFixed(1)}</strong>/s Peak
                          </span>
                          {burstWinStreak > 0 && (
                            <>
                              <span className="text-slate-600">·</span>
                              <span className="text-emerald-400 font-bold">
                                {burstWinStreak} Win Streak
                              </span>
                            </>
                          )}
                        </>
                      )}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setBurstRestartNonce((n) => n + 1);
                          setIsPlaying(true);
                        }}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-orange-500 px-4 text-[13px] font-bold text-slate-950 hover:bg-orange-400"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Rematch</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleRandomizeBurstMatchup}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#2D344A] bg-[#171B28] px-3.5 text-[13px] font-semibold text-slate-100 hover:border-orange-500/60"
                      >
                        <Shuffle className="h-3.5 w-3.5 text-orange-400" />
                        <span>Random Matchup</span>
                      </button>
                      {burstPlayMode === 'showcase' && (
                        <button
                          type="button"
                          onClick={() => {
                            setBurstPlayMode('qte');
                            setBurstRestartNonce((n) => n + 1);
                            setIsPlaying(true);
                          }}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-500 px-3.5 text-[13px] font-bold text-white hover:bg-rose-400"
                        >
                          <Gamepad2 className="h-3.5 w-3.5" />
                          <span>Play QTE</span>
                        </button>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </>
          )}

          {/* Minimal Top-Left Context Strip (Combo Studio only, Hidden in Focus Mode) */}
          {studioViewMode === 'combo' && !focusMode && (
            <div className="pointer-events-none absolute left-4 top-4 z-10 flex max-w-[min(520px,calc(100%-160px))] flex-col gap-2">
              <div className="pointer-events-auto rounded-xl border border-[#24293A] bg-[#11141E]/95 px-4 py-2.5 shadow-xl">
                <div className="flex items-center justify-between gap-3">
                  <h1 className="truncate text-[15px] font-bold tracking-tight text-slate-50">
                    {activeTitle}
                  </h1>
                  {randomComboMeta && playingCustomCombo && (
                    <button
                      type="button"
                      onClick={() => handleRandomizeCombo()}
                      className="inline-flex items-center gap-1 rounded-md border border-orange-500/40 bg-orange-500/10 px-2 py-0.5 text-xs font-semibold text-orange-300 hover:bg-orange-500/20 whitespace-nowrap shrink-0"
                    >
                      <Shuffle className="h-3 w-3" />
                      Re-Roll
                    </button>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] text-slate-400">
                  <span className="text-slate-200">{activeWeaponLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {activePoseSpec
                      ? 'Pose Freeze'
                      : `${activeTracks.length} ${activeTracks.length === 1 ? 'Move' : 'Moves'}`}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      continuityMode === 'adaptive'
                        ? 'text-orange-400'
                        : continuityMode === 'strictAerial'
                          ? 'text-rose-400'
                          : 'text-slate-400'
                    }
                  >
                    {activeContinuityLabel}
                  </span>
                  {currentTrackPlan?.isAdaptiveAirMelee && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-orange-300">Air Flash-Step</span>
                    </>
                  )}
                  {currentTrackPlan?.isAdaptiveRangedAirTrack && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-orange-300">Air Target Lock</span>
                    </>
                  )}
                </div>

                {/* Compact Clickable Sequence Step Strip (only when multi-move combo is active) */}
                {activeTracks.length > 1 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-[#24293A] pt-2">
                    {activeTracks.map((tr, idx) => {
                      const isCur = idx === safeTrackIndex;
                      const tp = continuityPlan.tracks[idx];
                      return (
                        <button
                          key={`${tr.clip.id}-${idx}`}
                          type="button"
                          onClick={() => {
                            setActiveTrackIndex(idx);
                            setCurrentFrame(0);
                          }}
                          title={cleanMoveName(tr.clip.title)}
                          className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                            isCur
                              ? 'bg-orange-500 text-slate-950 font-bold'
                              : 'bg-[#171B28] text-slate-300 hover:bg-[#1E2436] hover:text-white'
                          }`}
                        >
                          <span className="font-mono-tabular opacity-75">0{idx + 1}</span>
                          <span className="max-w-[110px] truncate">
                            {cleanMoveName(tr.clip.shortTitle)}
                          </span>
                          {(tp?.isAdaptiveAirMelee || tp?.isAdaptiveRangedAirTrack) && !isCur && (
                            <span className="text-[11px] text-orange-400" title="Adapted for airborne target">
                              ↑
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Minimal Top-Right Viewport Quick Controls (Hidden in Focus Mode) */}
          {!focusMode && (
            <div className="absolute right-4 top-4 z-20 flex items-center gap-2">
              {studioViewMode === 'combo' ? (
                /* Camera Dropdown */
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setCameraMenuOpen((o) => !o)}
                    className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#24293A] bg-[#11141E]/95 px-3 text-[13px] font-medium text-slate-200 hover:border-slate-500 hover:text-white whitespace-nowrap"
                  >
                    <Camera className="h-3.5 w-3.5 text-orange-400" />
                    <span>{activeCamLabel}</span>
                    <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                  </button>
                  {cameraMenuOpen && (
                    <div className="absolute right-0 mt-1.5 w-48 rounded-xl border border-[#24293A] bg-[#11141E] p-1.5 shadow-2xl">
                      {CAMERA_OPTIONS.map((cam) => (
                        <button
                          key={cam.id}
                          type="button"
                          onClick={() => {
                            setCameraPreset(cam.id);
                            setCameraResetNonce((n) => n + 1);
                            setCameraMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[13px] transition-colors ${
                            cameraPreset === cam.id
                              ? 'bg-orange-500/15 font-semibold text-orange-300'
                              : 'text-slate-300 hover:bg-[#1A1F2E] hover:text-white'
                          }`}
                        >
                          <span>{cam.label}</span>
                          <span className="font-mono-tabular text-xs text-slate-500">
                            {cam.keyHint}
                          </span>
                        </button>
                      ))}
                      <div className="my-1 border-t border-[#24293A]" />
                      <button
                        type="button"
                        onClick={() => {
                          setViewportOptions((p) => ({ ...p, autoOrbit: !p.autoOrbit }));
                          setCameraMenuOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[13px] text-slate-300 hover:bg-[#1A1F2E] hover:text-white"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Orbit className="h-3.5 w-3.5" />
                          Auto-Orbit
                        </span>
                        <span className="text-xs text-orange-400">
                          {viewportOptions.autoOrbit ? 'On' : 'Off'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <select
                  value={burstCameraStyle}
                  onChange={(e) => setBurstCameraStyle(e.target.value as BurstCameraStyle)}
                  aria-label="Burst Zone camera style"
                  title="Switch Burst Zone Camera Style"
                  className="h-9 rounded-lg border border-[#24293A] bg-[#11141E]/95 px-2.5 text-[13px] font-medium text-slate-200 hover:border-slate-500 focus:border-orange-500 focus:outline-none"
                >
                  <option value="director">Director Cuts</option>
                  <option value="side25d">Budokai 2.5D</option>
                  <option value="orbit360">Orbit 360°</option>
                </select>
              )}

              <button
                type="button"
                onClick={() => setSfxConfig((p) => ({ ...p, enabled: !p.enabled }))}
                title={sfxConfig.enabled ? 'Mute SFX (M)' : 'Unmute SFX (M)'}
                aria-label={sfxConfig.enabled ? 'Mute sound effects' : 'Unmute sound effects'}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#24293A] bg-[#11141E]/95 text-slate-300 hover:border-slate-500 hover:text-white"
              >
                {sfxConfig.enabled ? (
                  <Volume2 className="h-4 w-4 text-orange-400" />
                ) : (
                  <VolumeX className="h-4 w-4 text-slate-500" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setShortcutsOpen((o) => !o)}
                title="Keyboard Shortcuts (?)"
                aria-label="Keyboard shortcuts"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#24293A] bg-[#11141E]/95 text-slate-300 hover:border-slate-500 hover:text-white"
              >
                <Keyboard className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Crisp Floating Hit Counter on Active Impacts (Combo Studio) */}
          {studioViewMode === 'combo' && comboHud.visible && !focusMode && (
            <div className="pointer-events-none absolute right-6 top-1/2 z-10 -translate-y-1/2 text-right">
              <div
                className={`font-display text-5xl font-black italic tracking-tight ${
                  comboHud.isFinisher ? 'text-rose-500' : 'text-orange-400'
                }`}
              >
                {comboHud.hits}
                <span className="ml-1 text-xl not-italic text-slate-200">HIT</span>
              </div>
              <div className="mt-0.5 text-xs font-bold tracking-widest text-slate-300">
                {comboHud.tag}
              </div>
            </div>
          )}

          {/* Subtle Toast Notification */}
          {toast && (
            <div className="pointer-events-auto absolute bottom-5 left-1/2 z-30 -translate-x-1/2 rounded-xl border border-orange-500/40 bg-[#11141E] px-4 py-2 text-[13px] font-medium text-slate-100 shadow-2xl">
              {toast}
            </div>
          )}

          {/* FOCUS MODE FLOATING PLAYBACK BAR (Minimal chrome — hides everything else!) */}
          {focusMode && (
            <div className="absolute bottom-5 left-1/2 z-30 flex w-[min(740px,94%)] -translate-x-1/2 items-center justify-between gap-3 rounded-xl border border-[#24293A] bg-[#11141E]/95 px-4 py-2.5 shadow-2xl">
              {studioViewMode === 'combo' ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleStepFrame(-1)}
                    aria-label="Previous frame"
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#171B28] text-slate-200 hover:bg-[#22283A]"
                  >
                    <SkipBack className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="flex h-9 w-10 items-center justify-center rounded-lg bg-orange-500 text-slate-950 hover:bg-orange-400"
                  >
                    {isPlaying ? (
                      <Pause className="h-4 w-4 fill-current" />
                    ) : (
                      <Play className="h-4 w-4 fill-current" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStepFrame(1)}
                    aria-label="Next frame"
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#171B28] text-slate-200 hover:bg-[#22283A]"
                  >
                    <SkipForward className="h-4 w-4" />
                  </button>

                  <div className="relative flex flex-1 items-center">
                    <input
                      type="range"
                      min={0}
                      max={totalF}
                      value={clampedFrameInt}
                      onChange={(e) => handleScrubFrame(Number(e.target.value))}
                      aria-label="Timeline scrubber"
                      className="studio-slider w-full"
                    />
                  </div>

                  <span className="font-mono-tabular text-[13px] text-slate-300 whitespace-nowrap">
                    {String(clampedFrameInt).padStart(2, '0')} / {totalF}f
                  </span>

                  <button
                    type="button"
                    onClick={() => handleRandomizeCombo()}
                    title="Randomize Combo (R)"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#171B28] px-2.5 text-[13px] font-semibold text-orange-400 hover:bg-[#22283A] whitespace-nowrap"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    <span>Roll</span>
                  </button>
                </>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="flex h-9 w-10 items-center justify-center rounded-lg bg-orange-500 text-slate-950 hover:bg-orange-400"
                  >
                    {isPlaying ? (
                      <Pause className="h-4 w-4 fill-current" />
                    ) : (
                      <Play className="h-4 w-4 fill-current" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBurstRestartNonce((n) => n + 1);
                      setIsPlaying(true);
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#171B28] px-3 text-[13px] font-semibold text-slate-200 hover:bg-[#22283A]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Replay</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRandomizeBurstMatchup}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#171B28] px-3 text-[13px] font-semibold text-orange-400 hover:bg-[#22283A]"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    <span>Next Matchup</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setFocusMode(false)}
                title="Exit Focus Mode (F or Esc)"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#2D344A] bg-[#171B28] px-3 text-[13px] font-semibold text-slate-100 hover:border-orange-500/60 whitespace-nowrap"
              >
                <Minimize2 className="h-3.5 w-3.5" />
                <span>Exit</span>
              </button>
            </div>
          )}
        </main>

        {/* 3. COLLAPSIBLE RIGHT INSPECTOR SIDEBAR (Combo Studio only, Collapsed by default!) */}
        {studioViewMode === 'combo' && !focusMode && inspectorOpen && (
          <aside className="z-20 flex h-full w-[316px] shrink-0 flex-col border-l border-[#24293A] bg-[#11141E]">
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-[#24293A] px-4">
              <span className="text-sm font-bold text-slate-100">Studio Settings</span>
              <button
                type="button"
                onClick={() => setInspectorOpen(false)}
                aria-label="Close settings panel"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-[#1A1F2E] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-4">
              {/* Section A: Combo Continuity Mode (Reversible 3-Mode Selector) */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[13px] font-bold text-slate-200">Combo Continuity</h2>
                  <span className="text-xs text-slate-400">Airborne Engine</span>
                </div>
                <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#24293A] bg-[#0B0D14] p-1">
                  {CONTINUITY_OPTIONS.map((opt) => {
                    const active = continuityMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setContinuityMode(opt.id)}
                        className={`rounded-md py-1.5 text-[13px] font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-orange-500 text-slate-950'
                            : 'text-slate-400 hover:text-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[13px] leading-snug text-slate-400">
                  {CONTINUITY_OPTIONS.find((o) => o.id === continuityMode)?.desc}
                </p>

                {/* Randomizer Length & Stance Lead */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-slate-400">Combo Length</span>
                    <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#24293A] bg-[#0B0D14] p-1">
                      {([4, 5] as const).map((len) => (
                        <button
                          key={len}
                          type="button"
                          onClick={() => setRandomizerLength(len)}
                          className={`rounded py-1 text-[13px] font-semibold ${
                            randomizerLength === len
                              ? 'bg-[#1D2233] text-orange-400'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {len} Hits
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-slate-400">Stance Lead</span>
                    <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#24293A] bg-[#0B0D14] p-1">
                      <button
                        type="button"
                        onClick={() => setTuning((t) => ({ ...t, mirror: false }))}
                        className={`rounded py-1 text-[13px] font-semibold ${
                          !tuning.mirror
                            ? 'bg-[#1D2233] text-orange-400'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Orthodox
                      </button>
                      <button
                        type="button"
                        onClick={() => setTuning((t) => ({ ...t, mirror: true }))}
                        className={`rounded py-1 text-[13px] font-semibold ${
                          tuning.mirror
                            ? 'bg-[#1D2233] text-orange-400'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Southpaw
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              <div className="border-t border-[#24293A]" />

              {/* Section B: Viewport & Camera */}
              <section className="space-y-2.5">
                <h2 className="text-[13px] font-bold text-slate-200">Viewport & Scene</h2>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { key: 'showDummy', label: 'Target Dummy' },
                      { key: 'showTrail', label: 'Slash Trails' },
                      { key: 'hitstop', label: 'Impact Freeze' },
                      { key: 'cameraShake', label: 'Camera Shake' },
                      { key: 'showBones', label: 'Skeleton Rig' },
                      { key: 'xrayBones', label: 'X-Ray Bones' },
                      { key: 'showReachRings', label: 'Reach Rings' },
                      { key: 'autoOrbit', label: 'Auto-Orbit' },
                    ] as const
                  ).map((item) => {
                    const active = viewportOptions[item.key];
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() =>
                          setViewportOptions((prev) => ({
                            ...prev,
                            [item.key]: !prev[item.key],
                            ...(item.key === 'xrayBones' && !prev.xrayBones
                              ? { showBones: true }
                              : {}),
                          }))
                        }
                        className={`flex items-center justify-between rounded-lg border px-3 py-2 text-[13px] font-medium transition-colors ${
                          active
                            ? 'border-orange-500/50 bg-orange-500/12 text-slate-100'
                            : 'border-[#24293A] bg-[#171B28] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <span className="truncate">{item.label}</span>
                        {active ? (
                          <Eye className="h-3.5 w-3.5 shrink-0 text-orange-400" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>

              <div className="border-t border-[#24293A]" />

              {/* Section C: Animation Feel Sliders */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-[13px] font-bold text-slate-200">Animation Feel</h2>
                  <button
                    type="button"
                    onClick={() =>
                      setTuning({
                        attackSpeed: 1.0,
                        impactHoldFrames: 2,
                        anticipationCoil: 1.0,
                        mirror: tuning.mirror,
                      })
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-orange-400"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-slate-300">Attack Tempo</span>
                    <span className="font-mono-tabular text-orange-400">
                      {tuning.attackSpeed.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={75}
                    max={135}
                    step={5}
                    value={Math.round(tuning.attackSpeed * 100)}
                    onChange={(e) =>
                      setTuning((t) => ({ ...t, attackSpeed: Number(e.target.value) / 100 }))
                    }
                    className="studio-slider w-full"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-slate-300">Impact Hit-Stop Hold</span>
                    <span className="font-mono-tabular text-orange-400">
                      {tuning.impactHoldFrames}f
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
                    className="studio-slider w-full"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="text-slate-300">Anticipation Wind-Up</span>
                    <span className="font-mono-tabular text-orange-400">
                      {Math.round(tuning.anticipationCoil * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={75}
                    max={135}
                    step={5}
                    value={Math.round(tuning.anticipationCoil * 100)}
                    onChange={(e) =>
                      setTuning((t) => ({ ...t, anticipationCoil: Number(e.target.value) / 100 }))
                    }
                    className="studio-slider w-full"
                  />
                </div>
              </section>

              <div className="border-t border-[#24293A]" />

              {/* Section D: Collapsible Audio & SFX */}
              <section>
                <button
                  type="button"
                  onClick={() => setAudioSectionOpen((o) => !o)}
                  className="flex w-full items-center justify-between py-1 text-[13px] font-bold text-slate-200 hover:text-white"
                >
                  <span className="inline-flex items-center gap-2">
                    <Music className="h-4 w-4 text-orange-400" />
                    Sound Effects & Mix
                  </span>
                  {audioSectionOpen ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  )}
                </button>
                {audioSectionOpen && (
                  <div className="mt-3">
                    <CombatAudioPanel
                      activeClip={currentClip}
                      isSwordEquipped={viewportOptions.showSword}
                      isViewportPlaying={isPlaying}
                      sfxConfig={sfxConfig}
                      onSfxConfigChange={setSfxConfig}
                      onToast={showToast}
                    />
                  </div>
                )}
              </section>

              <div className="border-t border-[#24293A]" />

              {/* Section E: Collapsible Frame Data & QA Audit */}
              <section>
                <button
                  type="button"
                  onClick={() => setFrameDataOpen((o) => !o)}
                  className="flex w-full items-center justify-between py-1 text-[13px] font-bold text-slate-200 hover:text-white"
                >
                  <span>Frame Data & Rig Audit</span>
                  {frameDataOpen ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  )}
                </button>
                {frameDataOpen && (
                  <div className="mt-2.5 space-y-2 rounded-lg border border-[#24293A] bg-[#0B0D14] p-3 text-[13px]">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Phase</span>
                      <span className="font-semibold text-orange-400">{telemetry.phaseLabel}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Active Limb</span>
                      <span className="font-mono-tabular text-slate-200">
                        {telemetry.strikingLimb}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Strike Reach</span>
                      <span className="font-mono-tabular text-slate-200">
                        {telemetry.forwardReachM.toFixed(2)}m
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Limb Speed</span>
                      <span className="font-mono-tabular text-slate-200">
                        {telemetry.limbVelocityMps.toFixed(1)} m/s
                      </span>
                    </div>
                    {currentAudit && (
                      <div className="flex justify-between border-t border-[#24293A] pt-2">
                        <span className="text-slate-400">Physics QA</span>
                        <span
                          className={
                            currentAudit.passed
                              ? 'font-semibold text-emerald-400'
                              : 'font-semibold text-rose-400'
                          }
                        >
                          {currentAudit.passed ? 'Passed' : 'Review'} ·{' '}
                          {currentAudit.maxPlantedFootSlideCm.toFixed(1)}cm slide
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          </aside>
        )}
      </div>

      {/* 4. COMPACT BOTTOM BAR: TIMELINE + MOVE LIBRARY (Combo) OR 10-MATCHUP QUICK-STRIP (Burst Zone) */}
      {!focusMode && studioViewMode === 'burst' && (
        <section className="z-20 shrink-0 border-t border-[#24293A] bg-[#11141E]">
          <div className="flex items-center gap-3 px-4 py-2.5">
            {/* Compact Clash Transport */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                title="Play / Pause (Space)"
                aria-label={isPlaying ? 'Pause clash' : 'Play clash'}
                className="flex h-9 w-10 items-center justify-center rounded-lg bg-orange-500 text-slate-950 hover:bg-orange-400"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 fill-current" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setBurstRestartNonce((n) => n + 1);
                  setIsPlaying(true);
                }}
                title="Replay Burst Zone Clash"
                aria-label="Replay clash"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#24293A] bg-[#171B28] text-slate-200 hover:border-slate-500 hover:text-white"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <select
                value={playbackSpeed}
                onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                aria-label="Clash speed"
                className="h-9 rounded-lg border border-[#24293A] bg-[#171B28] px-2 font-mono-tabular text-[13px] font-semibold text-slate-200 focus:border-orange-500 focus:outline-none"
              >
                {SPEED_PRESETS.map((sp) => (
                  <option key={sp.value} value={sp.value}>
                    {sp.label}
                  </option>
                ))}
              </select>

              {burstPlayMode === 'qte' ? (
                <select
                  value={burstQteDifficulty}
                  onChange={(e) => {
                    setBurstQteDifficulty(e.target.value as BurstQteDifficulty);
                    setBurstRestartNonce((n) => n + 1);
                    setIsPlaying(true);
                  }}
                  aria-label="QTE Rival Difficulty"
                  title="QTE Rival Difficulty"
                  className="h-9 rounded-lg border border-rose-500/40 bg-[#171B28] px-2.5 text-[13px] font-semibold text-rose-300 focus:border-rose-400 focus:outline-none"
                >
                  <option value="casual">QTE: Casual</option>
                  <option value="shonen">QTE: Shonen</option>
                  <option value="zhard">QTE: Z-Hard</option>
                </select>
              ) : (
                <select
                  value={burstShowcaseWinner}
                  onChange={(e) => {
                    setBurstShowcaseWinner(e.target.value as BurstShowcaseWinner);
                    setBurstRestartNonce((n) => n + 1);
                    setIsPlaying(true);
                  }}
                  aria-label="Showcase Finisher Outcome"
                  title="Choose which fighter lands the finisher in Auto Duel"
                  className="h-9 rounded-lg border border-[#24293A] bg-[#171B28] px-2.5 text-[13px] font-semibold text-slate-200 focus:border-orange-500 focus:outline-none"
                >
                  <option value="alternate">Win: Alternate</option>
                  <option value="hero">Win: Hero</option>
                  <option value="rival">Win: Rival</option>
                </select>
              )}
            </div>

            {/* Horizontal 10 Iconic Matchup Quick-Bar */}
            <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
              {CANONICAL_BURST_MATCHUPS.map((m) => {
                const isSelected =
                  (burstWeaponA === m.weaponA && burstWeaponB === m.weaponB) ||
                  (burstWeaponA === m.weaponB && burstWeaponB === m.weaponA);
                const labelA =
                  RANDOMIZER_WEAPON_CLASSES.find((w) => w.id === m.weaponA)?.shortLabel ?? m.weaponA;
                const labelB =
                  RANDOMIZER_WEAPON_CLASSES.find((w) => w.id === m.weaponB)?.shortLabel ?? m.weaponB;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setBurstWeaponA(m.weaponA);
                      setBurstWeaponB(m.weaponB);
                      setBurstRestartNonce((n) => n + 1);
                      setIsPlaying(true);
                    }}
                    title={`${m.title} — ${m.subtitle}`}
                    className={`rounded-lg border px-3 py-1.5 text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'border-orange-500 bg-[#1D2233] text-orange-300'
                        : 'border-[#24293A] bg-[#141824] text-slate-300 hover:border-slate-500 hover:text-white'
                    }`}
                  >
                    {labelA} <span className="text-slate-500">vs</span> {labelB}
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {!focusMode && studioViewMode === 'combo' && (
        <section className="z-20 shrink-0 border-t border-[#24293A] bg-[#11141E]">
          {/* Compact Playback Transport & Scrubber Row */}
          <div className="flex flex-wrap items-center gap-3 px-4 py-2.5">
            {/* Transport Buttons */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => handleStepFrame(-1)}
                title="Previous frame (←)"
                aria-label="Previous frame"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#24293A] bg-[#171B28] text-slate-200 hover:border-slate-500 hover:text-white"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                title="Play / Pause (Space)"
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="flex h-9 w-11 items-center justify-center rounded-lg bg-orange-500 text-slate-950 transition-colors hover:bg-orange-400"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 fill-current" />
                )}
              </button>
              <button
                type="button"
                onClick={() => handleStepFrame(1)}
                title="Next frame (→)"
                aria-label="Next frame"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#24293A] bg-[#171B28] text-slate-200 hover:border-slate-500 hover:text-white"
              >
                <SkipForward className="h-4 w-4" />
              </button>
            </div>

            {/* Frame & Time Readout */}
            <div className="hidden sm:flex items-center gap-2 font-mono-tabular text-[13px] text-slate-300 shrink-0">
              <span className="font-semibold text-slate-100">
                {String(clampedFrameInt).padStart(2, '0')} / {totalF}f
              </span>
              <span className="text-slate-600">·</span>
              <span className="text-slate-400">
                {currentSec}s / {totalSec}s
              </span>
            </div>

            {/* Scrubber Track with Crisp Hit (Crimson) & Chain (Orange) Markers */}
            <div className="relative flex min-w-[180px] flex-1 flex-col justify-center px-1">
              <div className="relative flex h-6 items-center">
                <div className="pointer-events-none absolute inset-x-0 h-1.5 overflow-hidden rounded-full bg-[#1E2436]">
                  <div
                    className="h-full bg-gradient-to-r from-orange-500 to-rose-500"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                {!currentClip.isLoop &&
                  currentTrack.effectiveContacts.map((cf, i) => (
                    <button
                      key={`hit-${i}`}
                      type="button"
                      onClick={() => handleScrubFrame(cf)}
                      title={`Jump to Hit frame ${cf} (C)`}
                      style={{ left: `${(cf / totalF) * 100}%` }}
                      className="absolute top-1/2 z-10 h-3.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-500 hover:scale-y-125"
                    />
                  ))}
                {!currentClip.isLoop && (
                  <button
                    type="button"
                    onClick={() => handleScrubFrame(currentTrack.effectiveCancel)}
                    title={`Jump to Chain window frame ${currentTrack.effectiveCancel} (X)`}
                    style={{ left: `${(currentTrack.effectiveCancel / totalF) * 100}%` }}
                    className="absolute top-1/2 z-10 h-3.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-orange-400 hover:scale-y-125"
                  />
                )}
                <input
                  type="range"
                  min={0}
                  max={totalF}
                  value={clampedFrameInt}
                  onChange={(e) => handleScrubFrame(Number(e.target.value))}
                  aria-label="Animation timeline scrubber"
                  className="studio-slider relative z-20 w-full"
                />
              </div>
            </div>

            {/* Speed Dropdown + Capture Frame + Move Library Expand Button */}
            <div className="flex items-center gap-2 shrink-0">
              <select
                value={playbackSpeed}
                onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                aria-label="Playback speed"
                className="h-9 rounded-lg border border-[#24293A] bg-[#171B28] px-2.5 font-mono-tabular text-[13px] font-semibold text-slate-200 focus:border-orange-500 focus:outline-none"
              >
                {SPEED_PRESETS.map((sp) => (
                  <option key={sp.value} value={sp.value}>
                    {sp.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleCaptureCurrentFramePose}
                title="Capture current frame into Pose Library"
                className="hidden md:inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#24293A] bg-[#171B28] px-3 text-[13px] font-medium text-slate-200 hover:border-orange-500/50 hover:text-white whitespace-nowrap"
              >
                <Bookmark className="h-3.5 w-3.5 text-orange-400" />
                <span>Capture Pose</span>
              </button>

              <button
                type="button"
                onClick={() => setLibraryOpen((o) => !o)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-semibold transition-colors whitespace-nowrap ${
                  libraryOpen
                    ? 'border-orange-500/60 bg-orange-500/15 text-orange-300'
                    : 'border-[#24293A] bg-[#171B28] text-slate-200 hover:border-slate-500 hover:text-white'
                }`}
              >
                <span>Move Library</span>
                {libraryOpen ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronUp className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {/* EXPANDABLE MOVE LIBRARY DRAWER (Collapsed by default!) */}
          {libraryOpen && (
            <div className="flex h-[290px] flex-col border-t border-[#24293A] bg-[#0E111A]">
              {/* Drawer Header: Tabs + Search + Close */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24293A] px-4 py-2">
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'combos', label: `Combos (${COMBAT_CHAIN_PRESETS.length})` },
                      { id: 'moves', label: `All Moves (${COMBAT_CLIPS.length})` },
                      { id: 'poses', label: `Poses (${allPoseSpecs.length})` },
                      { id: 'builder', label: `Builder (${customComboIds.length})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setLibraryTab(tab.id)}
                      className={`rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-colors whitespace-nowrap ${
                        libraryTab === tab.id
                          ? 'bg-[#1D2233] text-orange-400'
                          : 'text-slate-400 hover:bg-[#161A26] hover:text-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  {libraryTab !== 'builder' && (
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search moves or combos..."
                        className="h-8 w-52 rounded-lg border border-[#24293A] bg-[#151926] pl-8 pr-3 text-[13px] text-slate-100 placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
                      />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setLibraryOpen(false)}
                    aria-label="Collapse Move Library"
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-[#1A1F2E] hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Drawer Tab Content */}
              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
                {/* TAB 1: CURATED COMBOS */}
                {libraryTab === 'combos' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'featured', label: 'Featured' },
                          { id: 'all', label: 'All Combos' },
                          { id: 'pistols', label: 'Dual Guns' },
                          { id: 'bow', label: 'Archer' },
                          { id: 'sword', label: 'Sword' },
                          { id: 'h2h', label: 'Hand-to-Hand' },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setComboShelfFilter(f.id)}
                          className={`rounded-md px-2.5 py-1 text-[13px] font-medium transition-colors whitespace-nowrap ${
                            comboShelfFilter === f.id
                              ? 'bg-orange-500 text-slate-950 font-semibold'
                              : 'bg-[#171B28] text-slate-300 hover:bg-[#1E2436] hover:text-white'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                      {visibleComboPresets.map((preset) => {
                        const active =
                          !playingCustomCombo && !activePoseId && activeChainId === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => selectChainPreset(preset.id)}
                            className={`flex flex-col items-start rounded-xl border p-3 text-left transition-colors ${
                              active
                                ? 'border-orange-500 bg-[#1B1F30]'
                                : 'border-[#24293A] bg-[#141824] hover:border-slate-500 hover:bg-[#191E2E]'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between gap-2">
                              <span className="truncate text-[14px] font-bold text-slate-100">
                                {preset.label}
                              </span>
                              <span className="font-mono-tabular text-xs text-orange-400 shrink-0">
                                {preset.clipIds.length} moves
                              </span>
                            </div>
                            <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-slate-400">
                              {preset.tagline ?? preset.description}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* TAB 2: ALL 138 MOVES */}
                {libraryTab === 'moves' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            { id: 'all', label: 'All' },
                            { id: 'rush', label: 'Fast' },
                            { id: 'heavy', label: 'Heavy / Launch' },
                            { id: 'finisher', label: 'Finishers' },
                            { id: 'favorites', label: `Starred (${favoriteIds.length})` },
                          ] as const
                        ).map((rf) => (
                          <button
                            key={rf.id}
                            type="button"
                            onClick={() => setRoleFilter(rf.id)}
                            className={`rounded-md px-2.5 py-1 text-[13px] font-medium whitespace-nowrap ${
                              roleFilter === rf.id
                                ? 'bg-orange-500 text-slate-950 font-semibold'
                                : 'bg-[#171B28] text-slate-300 hover:bg-[#1E2436]'
                            }`}
                          >
                            {rf.label}
                          </button>
                        ))}
                      </div>

                      <select
                        value={categoryFilter}
                        onChange={(e) => setCategoryFilter(e.target.value as CombatCategoryId)}
                        aria-label="Filter move category"
                        className="h-8 rounded-lg border border-[#24293A] bg-[#171B28] px-2.5 text-[13px] text-slate-200 focus:border-orange-500 focus:outline-none"
                      >
                        {COMBAT_CATEGORIES.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.label} ({getCombatClipsByCategory(cat.id).length})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                      {filteredPlaybookClips.map((clip) => {
                        const isActive =
                          !playingCustomCombo &&
                          !activeChainId &&
                          !activePoseId &&
                          activeClipId === clip.id;
                        const isFav = favoriteSet.has(clip.id);
                        return (
                          <div
                            key={clip.id}
                            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition-colors ${
                              isActive
                                ? 'border-orange-500 bg-[#1B1F30]'
                                : 'border-[#24293A] bg-[#141824] hover:border-slate-500'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => selectSingleClip(clip.id)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="truncate text-[13px] font-semibold text-slate-100">
                                {cleanMoveName(clip.title)}
                              </div>
                              <div className="mt-0.5 text-xs text-slate-400">
                                {clip.categoryLabel} · {clip.frames}f
                              </div>
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleFavorite(clip.id)}
                                title={isFav ? 'Remove star' : 'Star move'}
                                className={`rounded-md p-1.5 ${
                                  isFav ? 'text-orange-400' : 'text-slate-500 hover:text-slate-200'
                                }`}
                              >
                                <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setCustomComboIds((prev) => [...prev, clip.id]);
                                  showToast(`Added "${cleanMoveName(clip.shortTitle)}" to Builder.`);
                                }}
                                title="Add to Custom Combo Builder"
                                className="rounded-md bg-[#1D2233] p-1.5 text-slate-300 hover:bg-orange-500 hover:text-slate-950"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* TAB 3: SHONEN POSE LIBRARY */}
                {libraryTab === 'poses' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {COMBAT_POSE_CATEGORIES.map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setPoseCategoryFilter(cat.id)}
                            className={`rounded-md px-2.5 py-1 text-[13px] font-medium whitespace-nowrap ${
                              poseCategoryFilter === cat.id
                                ? 'bg-orange-500 text-slate-950 font-semibold'
                                : 'bg-[#171B28] text-slate-300 hover:bg-[#1E2436]'
                            }`}
                          >
                            {cat.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleCaptureCurrentFramePose}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-orange-500/50 bg-orange-500/15 px-3 py-1.5 text-[13px] font-semibold text-orange-300 hover:bg-orange-500/25 whitespace-nowrap"
                        >
                          <Bookmark className="h-3.5 w-3.5" />
                          Capture Frame
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleExportPosePack(
                              visiblePoseSpecs,
                              `${poseCategoryFilter} Poses`,
                              poseCategoryFilter,
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D2233] px-3 py-1.5 text-[13px] font-semibold text-slate-200 hover:bg-[#272E44] whitespace-nowrap"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Export Poses ({visiblePoseSpecs.length})
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                      {visiblePoseSpecs.map((pose) => {
                        const isActive = activePoseId === pose.id;
                        const isCustom = pose.category === 'custom';
                        return (
                          <div
                            key={pose.id}
                            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                              isActive
                                ? 'border-orange-500 bg-[#1B1F30]'
                                : 'border-[#24293A] bg-[#141824] hover:border-slate-500'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => selectPose(pose.id)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="truncate text-[13px] font-semibold text-slate-100">
                                {pose.name}
                              </div>
                              <div className="mt-0.5 truncate text-xs text-slate-400">
                                {pose.categoryLabel} · {pose.tagline}
                              </div>
                            </button>
                            {isCustom && (
                              <button
                                type="button"
                                onClick={() => handleDeleteCustomPose(pose.id)}
                                title="Delete captured pose"
                                className="rounded-md p-1.5 text-slate-500 hover:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* TAB 4: CUSTOM COMBO BUILDER */}
                {libraryTab === 'builder' && (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {/* Left: Active Sequence & Saved Slots */}
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[13px] font-bold text-slate-200">
                          Active Sequence ({customComboClips.length} moves)
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={startCustomComboPreview}
                            className="inline-flex items-center gap-1 rounded-lg bg-orange-500 px-3 py-1 text-[13px] font-bold text-slate-950 hover:bg-orange-400"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" />
                            Play
                          </button>
                          <button
                            type="button"
                            onClick={handleSaveCustomCombo}
                            className="rounded-lg border border-[#24293A] bg-[#171B28] px-2.5 py-1 text-[13px] font-medium text-slate-200 hover:border-slate-500"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={handleExportCustomComboZip}
                            className="rounded-lg border border-[#24293A] bg-[#171B28] px-2.5 py-1 text-[13px] font-medium text-slate-200 hover:border-slate-500"
                          >
                            Export ZIP
                          </button>
                          <button
                            type="button"
                            onClick={() => setCustomComboIds([])}
                            className="rounded-lg border border-[#24293A] bg-[#171B28] px-2.5 py-1 text-[13px] font-medium text-slate-400 hover:text-rose-400"
                          >
                            Clear
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        {customComboClips.map((clip, idx) => (
                          <div
                            key={`${clip.id}-${idx}`}
                            className="flex items-center justify-between gap-2 rounded-lg border border-[#24293A] bg-[#141824] px-3 py-1.5"
                          >
                            <span className="truncate text-[13px] text-slate-100">
                              <span className="mr-2 font-mono-tabular text-orange-400">
                                0{idx + 1}
                              </span>
                              {cleanMoveName(clip.title)}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => moveCustomComboItem(idx, -1)}
                                disabled={idx === 0}
                                className="rounded p-1 text-slate-400 hover:text-white disabled:opacity-30"
                              >
                                <ArrowLeft className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveCustomComboItem(idx, 1)}
                                disabled={idx === customComboClips.length - 1}
                                className="rounded p-1 text-slate-400 hover:text-white disabled:opacity-30"
                              >
                                <ArrowRight className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setCustomComboIds((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="rounded p-1 text-slate-400 hover:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      {savedCombos.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <span className="text-xs font-semibold text-slate-400">Saved Slots</span>
                          <div className="flex flex-wrap gap-1.5">
                            {savedCombos.map((slot) => (
                              <div
                                key={slot.id}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#24293A] bg-[#141824] px-2.5 py-1 text-[13px]"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCustomComboIds(slot.clipIds);
                                    setActivePoseId(null);
                                    setActiveChainId(null);
                                    setRandomComboMeta(null);
                                    setPlayingCustomCombo(true);
                                    setActiveTrackIndex(0);
                                    setCurrentFrame(0);
                                    setIsPlaying(true);
                                  }}
                                  className="text-slate-200 hover:text-orange-400"
                                >
                                  {slot.name}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSavedCombo(slot.id)}
                                  className="text-slate-500 hover:text-rose-400"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Right: Quick Search & Add Moves */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-bold text-slate-200">Add Moves</span>
                        <input
                          type="text"
                          value={builderSearch}
                          onChange={(e) => setBuilderSearch(e.target.value)}
                          placeholder="Filter moves to add..."
                          className="h-8 w-52 rounded-lg border border-[#24293A] bg-[#151926] px-3 text-[13px] text-slate-100 placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
                        />
                      </div>
                      <div className="grid max-h-[168px] grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                        {builderPaletteClips.slice(0, 48).map((clip) => (
                          <button
                            key={clip.id}
                            type="button"
                            onClick={() => setCustomComboIds((prev) => [...prev, clip.id])}
                            className="flex items-center justify-between gap-2 rounded-lg border border-[#24293A] bg-[#141824] px-2.5 py-1.5 text-left text-[13px] text-slate-200 hover:border-orange-500/60 hover:text-white"
                          >
                            <span className="truncate">{cleanMoveName(clip.shortTitle)}</span>
                            <Plus className="h-3.5 w-3.5 shrink-0 text-orange-400" />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 5. KEYBOARD SHORTCUTS MODAL */}
      {shortcutsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[#24293A] bg-[#11141E] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#24293A]">
              <h2 className="text-base font-bold text-slate-100">Keyboard Shortcuts</h2>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-[#1A1F2E] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {SHORTCUT_LIST.map((item) => (
                <div
                  key={item.keys}
                  className="flex items-center justify-between text-[13px]"
                >
                  <span className="text-slate-300">{item.desc}</span>
                  <kbd className="rounded-md border border-[#2D344A] bg-[#171B28] px-2 py-0.5 font-mono-tabular text-xs font-semibold text-orange-300">
                    {item.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 6. UNITY & BLENDER EXPORT MODAL */}
      <CombatExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        activeClip={currentClip}
        activeCategory={categoryFilter}
        activeComboClips={activeTracks.map((t) => t.clip)}
        activeComboLabel={activeTitle}
        customComboClips={customComboClips}
        tuning={tuning}
        continuityMode={continuityMode}
        onToast={showToast}
      />

      {/* 7. BURST ZONE 1:1 UNITY 6 DUAL-FIGHTER EXPORT MODAL */}
      {burstExportOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => !burstExportBusy && setBurstExportOpen(false)}
        >
          <div
            className="w-full max-w-xl rounded-2xl border border-[#2A3044] bg-[#11141E] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-50">
                  Export Burst Zone for Unity 6
                </h2>
                <p className="mt-1 text-[13px] text-slate-400">
                  Bakes synchronized 60 FPS Hero &amp; Rival montages with Bow-Shield Parry,
                  Gun-Kata Weave, DBZ hitstop speed curves, skeletal KO reactions, and drop-in C#
                  runtime scripts.
                </p>
              </div>
              <button
                type="button"
                disabled={burstExportBusy}
                onClick={() => setBurstExportOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#24293A] bg-[#171B28] text-slate-300 hover:text-white disabled:opacity-40"
                aria-label="Close Burst Zone Export"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {/* Primary Option: Active Matchup 1:1 Unity Package */}
              <button
                type="button"
                disabled={burstExportBusy}
                onClick={handleExportBurstDuelZip}
                className="w-full rounded-xl border border-orange-500/60 bg-orange-500/10 p-4 text-left transition-colors hover:bg-orange-500/15 disabled:opacity-50"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="text-[15px] font-bold text-orange-300">
                    Active Matchup · 1:1 Dual-Fighter Unity Pack
                  </div>
                  <span className="rounded-md bg-orange-500 px-2 py-0.5 text-xs font-bold text-slate-950">
                    11 Clips + C#
                  </span>
                </div>
                <div className="mt-1 text-[13px] font-medium text-slate-200">
                  {activeBurstMatchup.title}
                </div>
                <p className="mt-1 text-[13px] text-slate-400">
                  8 frame-locked Hero &amp; Rival montage clips (Intro, 4-Round Clash, Hero Win +
                  Rival KO, Rival Win + Hero KO), 3 standalone KO clips, Choreography JSON, plus{' '}
                  <span className="text-slate-200">ShonenBurstZoneDirector.cs</span>,{' '}
                  <span className="text-slate-200">ShonenAfterimageGhostPool.cs</span> &amp;{' '}
                  <span className="text-slate-200">ShonenHyperspaceVortexFX.cs</span>.
                </p>
              </button>

              {/* Master Option: All 10 Unique Weapon Matchups */}
              <button
                type="button"
                disabled={burstExportBusy}
                onClick={handleExportAllBurstMatchupsZip}
                className="w-full rounded-xl border border-[#2D344A] bg-[#171B28] p-4 text-left transition-colors hover:border-rose-500/60 hover:bg-[#1C2131] disabled:opacity-50"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="text-[15px] font-bold text-slate-100">
                    All 10 Weapon Matchups · Master Unity Burst Pack
                  </div>
                  <span className="rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-xs font-semibold text-rose-300">
                    83 Clips + C#
                  </span>
                </div>
                <p className="mt-1 text-[13px] text-slate-400">
                  Exports every weapon pairing (Sword, Hand-to-Hand, Quincy Bow, Dual Pistols) with
                  all 10 Choreography JSON timelines and the complete Unity 6 C# Director suite.
                </p>
              </button>

              {/* Utility Option: Individual Source Clips */}
              <button
                type="button"
                disabled={burstExportBusy}
                onClick={handleExportBurstRawClipsZip}
                className="w-full rounded-xl border border-[#24293A] bg-[#0D1018] px-4 py-3 text-left transition-colors hover:border-slate-500 disabled:opacity-50"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="text-[14px] font-semibold text-slate-200">
                    Raw Individual Source Clips Only
                  </div>
                  <span className="text-xs text-slate-400">Un-choreographed attacks</span>
                </div>
              </button>
            </div>

            {burstExportBusy && (
              <div className="mt-4 flex items-center gap-2 text-[13px] font-medium text-orange-300">
                <Zap className="h-4 w-4 animate-pulse" />
                <span>Baking 60 FPS Dual-Fighter 52-bone Mixamo skeletons &amp; Unity C# pack…</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
