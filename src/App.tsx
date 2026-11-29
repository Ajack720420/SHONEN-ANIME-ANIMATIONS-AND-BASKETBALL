import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Archive,
  Box,
  ChevronDown,
  Download,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import {
  CLIP_CATEGORIES,
  CategoryFilterId,
  getCategoryById,
  getClipsForCategory,
} from './animation/categories';
import { ANIMATION_CLIPS } from './animation/clips';
import { buildDownloadAllZip, triggerFileDownload } from './animation/exporters';
import {
  AnimationClipSpec,
  CameraPresetId,
  TuningOptions,
  ViewportOptions,
} from './animation/rigSpec';
import { buildUnityPackZip } from './animation/unityExporter';
import { ExportModal } from './components/ExportModal';
import { CombatStudioView } from './combat/CombatStudioView';
import { Viewport3D, Viewport3DHandle } from './scene/Viewport3D';

type StudioMode = 'basketball' | 'shonen';
type DockTab = 'animations' | 'tuning' | 'view';

const SPEED_OPTIONS = [0.15, 0.25, 0.5, 1.0];

const CAMERA_LABELS: { id: CameraPresetId; label: string }[] = [
  { id: 'broadcast', label: 'Broadcast 3/4' },
  { id: 'rimSide', label: 'Rim Side' },
  { id: 'baseline', label: 'Low Baseline' },
  { id: 'front', label: 'Front Mirror' },
  { id: 'topDown', label: 'Top Footwork' },
];

function BasketballMark() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="12" cy="12" r="10" fill="#F97316" stroke="#FEF3C7" strokeWidth="1.5" />
      <path d="M2.2 12H21.8" stroke="#1E1B18" strokeWidth="1.35" strokeLinecap="round" />
      <path d="M12 2.2V21.8" stroke="#1E1B18" strokeWidth="1.35" strokeLinecap="round" />
      <path
        d="M5.2 4.8C8.1 7.6 8.1 16.4 5.2 19.2"
        stroke="#1E1B18"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      <path
        d="M18.8 4.8C15.9 7.6 15.9 16.4 18.8 19.2"
        stroke="#1E1B18"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function App() {
  const [studioMode, setStudioMode] = useState<StudioMode>('shonen');
  const viewportRef = useRef<Viewport3DHandle | null>(null);

  // Showcase the Signature NBA Shooting Forms collection
  const [activeClipId, setActiveClipId] = useState<string>('form_shawn_marion');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilterId>('forms');
  const [isPlaying, setIsPlaying] = useState(true);
  const [speed, setSpeed] = useState(0.5);
  const [loop, setLoop] = useState(true);
  const [normalizedTime, setNormalizedTime] = useState(0);
  const [scrubTime, setScrubTime] = useState(0);
  const [scrubNonce, setScrubNonce] = useState(0);
  const [inContact, setInContact] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState('Sternum Tuck & Bouncy Knee Coil');
  const [footworkLabel, setFootworkLabel] = useState<string | null>('Rib-Pinned Sternum Tuck');

  // Biomechanics & export tuning
  const [tuning, setTuning] = useState<TuningOptions>({
    rootMotion: true,
    mirror: false,
    explosiveness: 1.0,
    exportFps: 60,
  });

  // Viewport inspection toggles
  const [viewOpts, setViewOpts] = useState<ViewportOptions>({
    showBones: false,
    xrayBones: false,
    showTrail: true,
    showHitbox: true,
    showContext: true,
  });

  // Camera, dock & download state
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>('broadcast');
  const [cameraNonce, setCameraNonce] = useState(0);
  const [dockTab, setDockTab] = useState<DockTab>('animations');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const dockBodyRef = useRef<HTMLDivElement | null>(null);
  const [dockBodyHeight, setDockBodyHeight] = useState(236);
  const prefersReducedMotion = useReducedMotion();
  const [exportOpen, setExportOpen] = useState(false);
  const [downloadingBlenderZip, setDownloadingBlenderZip] = useState(false);
  const [downloadingUnityZip, setDownloadingUnityZip] = useState(false);
  const [downloadToast, setDownloadToast] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (studioMode !== 'basketball') return;
    const el = dockBodyRef.current;
    if (!el) return;

    const measure = () => {
      const h = el.offsetHeight;
      if (h > 0) setDockBodyHeight(h);
    };
    measure();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [studioMode, dockTab]);

  const dockSpring = useMemo(
    () =>
      prefersReducedMotion
        ? { duration: 0.14, ease: 'easeOut' as const }
        : {
            type: 'spring' as const,
            stiffness: 380,
            damping: 32,
            mass: 0.85,
          },
    [prefersReducedMotion],
  );

  const activeClip = useMemo(
    () => ANIMATION_CLIPS.find((c) => c.id === activeClipId) ?? ANIMATION_CLIPS[0],
    [activeClipId],
  );

  const activeCategory = useMemo(
    () => getCategoryById(categoryFilter),
    [categoryFilter],
  );

  const visibleClips = useMemo(
    () => getClipsForCategory(ANIMATION_CLIPS, categoryFilter),
    [categoryFilter],
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilterId, number> = {
      forms: 0,
      jumpshot: 0,
      standing: 0,
      dribble: 0,
      dunk: 0,
      layup: 0,
      block: 0,
      steal: 0,
      all: ANIMATION_CLIPS.length,
    };
    for (const cat of CLIP_CATEGORIES) {
      counts[cat.id] = getClipsForCategory(ANIMATION_CLIPS, cat.id).length;
    }
    return counts;
  }, []);

  const totalFrames = Math.max(12, Math.round(activeClip.durationSec * tuning.exportFps));
  const currentFrame = Math.min(totalFrames, Math.round(normalizedTime * totalFrames));
  const currentSeconds = normalizedTime * activeClip.durationSec;

  const selectClip = useCallback((clipId: string) => {
    setActiveClipId(clipId);
    setScrubTime(0);
    setNormalizedTime(0);
    setScrubNonce((n) => n + 1);
    setIsPlaying(true);
  }, []);

  const selectCategory = useCallback(
    (catId: CategoryFilterId, autoSelectFirstClip = false) => {
      setCategoryFilter(catId);
      setDockTab('animations');
      setDockCollapsed(false);
      if (autoSelectFirstClip) {
        const list = getClipsForCategory(ANIMATION_CLIPS, catId);
        if (list.length > 0 && !list.some((c) => c.id === activeClipId)) {
          selectClip(list[0].id);
        }
      }
    },
    [activeClipId, selectClip],
  );

  const handleScrub = useCallback((nextNormalized: number) => {
    const clamped = Math.max(0, Math.min(1, nextNormalized));
    setIsPlaying(false);
    setNormalizedTime(clamped);
    setScrubTime(clamped);
    setScrubNonce((n) => n + 1);
  }, []);

  const stepFrame = useCallback(
    (deltaFrames: number) => {
      const nextFrame = (currentFrame + deltaFrames + totalFrames + 1) % (totalFrames + 1);
      handleScrub(nextFrame / totalFrames);
    },
    [currentFrame, totalFrames, handleScrub],
  );

  const handleTimeUpdate = useCallback(
    (t: number, contact: boolean, label: string, fwLabel: string | null) => {
      setNormalizedTime(t);
      setInContact(contact);
      setPhaseLabel(label);
      setFootworkLabel(fwLabel);
    },
    [],
  );

  const handleSelectCamera = useCallback((preset: CameraPresetId) => {
    setCameraPreset(preset);
    setCameraNonce((n) => n + 1);
  }, []);

  const handleExportGLB = useCallback(async () => {
    if (!viewportRef.current) {
      throw new Error('Viewport unavailable');
    }
    return viewportRef.current.exportCurrentGLB();
  }, []);

  const handleExportClipsGLB = useCallback(async (clips: AnimationClipSpec[]) => {
    if (!viewportRef.current) {
      throw new Error('Viewport unavailable');
    }
    return viewportRef.current.exportAllClipsGLB(clips);
  }, []);

  const handleExportUnityClipsGLB = useCallback(async (clips: AnimationClipSpec[]) => {
    if (!viewportRef.current) {
      throw new Error('Viewport unavailable');
    }
    return viewportRef.current.exportUnityAllGLB(clips);
  }, []);

  // Downloads Unity 1:1 Pack scoped to the currently active category (or All 50 if 'all' is selected)
  const handleDownloadCategoryUnityPack = useCallback(async () => {
    if (downloadingUnityZip) return;
    try {
      setDownloadingUnityZip(true);
      const clipsToExport = visibleClips;
      const tag = `${tuning.mirror ? 'Mirrored_' : ''}${
        tuning.rootMotion ? 'RootMotion' : 'InPlace'
      }_60fps`;
      const zipSlug =
        categoryFilter === 'all'
          ? `All${clipsToExport.length}Clips`
          : `${activeCategory.fileSlug}_${clipsToExport.length}Clips`;
      const zipBlob = await buildUnityPackZip(
        clipsToExport,
        tuning,
        () => handleExportUnityClipsGLB(clipsToExport),
        activeCategory.fileSlug,
      );
      const zipName = `CourtRig_Unity_1to1_${zipSlug}_${tag}.zip`;
      triggerFileDownload(zipBlob, zipName, 'application/zip');
      setDownloadToast(
        `Downloaded ${zipName} (${clipsToExport.length} ${activeCategory.label} clips — drop Assets/CourtRig into Unity & run Tools → CourtRig → 1. Build 1:1 Rig).`,
      );
      window.setTimeout(() => setDownloadToast(null), 6500);
    } catch {
      setDownloadToast('Unable to build Unity Pack right now. Try Export Pack.');
      window.setTimeout(() => setDownloadToast(null), 4000);
    } finally {
      setDownloadingUnityZip(false);
    }
  }, [
    downloadingUnityZip,
    visibleClips,
    tuning,
    categoryFilter,
    activeCategory,
    handleExportUnityClipsGLB,
  ]);

  // Downloads Blender / BVH / GLB Pack scoped to the currently active category
  const handleDownloadCategoryBlenderPack = useCallback(async () => {
    if (downloadingBlenderZip) return;
    try {
      setDownloadingBlenderZip(true);
      const clipsToExport = visibleClips;
      const tag = `${tuning.mirror ? 'Mirrored_' : ''}${
        tuning.rootMotion ? 'RootMotion' : 'InPlace'
      }_${tuning.exportFps}fps`;
      const zipSlug =
        categoryFilter === 'all'
          ? `All${clipsToExport.length}Clips`
          : `${activeCategory.fileSlug}_${clipsToExport.length}Clips`;
      const zipBlob = await buildDownloadAllZip(
        clipsToExport,
        tuning,
        () => handleExportClipsGLB(clipsToExport),
        activeCategory.fileSlug,
      );
      const zipName = `CourtRig_${zipSlug}_${tag}.zip`;
      triggerFileDownload(zipBlob, zipName, 'application/zip');
      setDownloadToast(
        `Downloaded ${zipName} (Master .py, ${clipsToExport.length} .py & .bvh files, and multi-clip .glb).`,
      );
      window.setTimeout(() => setDownloadToast(null), 5000);
    } catch {
      setDownloadToast('Unable to build ZIP archive right now. Try Export Pack.');
      window.setTimeout(() => setDownloadToast(null), 4000);
    } finally {
      setDownloadingBlenderZip(false);
    }
  }, [
    downloadingBlenderZip,
    visibleClips,
    tuning,
    categoryFilter,
    activeCategory,
    handleExportClipsGLB,
  ]);

  // Keyboard shortcuts for animator workflow (Basketball mode only)
  useEffect(() => {
    if (studioMode !== 'basketball') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (exportOpen) {
        if (e.key === 'Escape') setExportOpen(false);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepFrame(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepFrame(-1);
      } else if (e.key.toLowerCase() === 'h') {
        setDockCollapsed((c) => !c);
      } else if (e.key >= '1' && e.key <= '9') {
        const idx = Number(e.key) - 1;
        if (visibleClips[idx]) {
          selectClip(visibleClips[idx].id);
        }
      } else if (e.key === '0' && visibleClips[9]) {
        selectClip(visibleClips[9].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [studioMode, exportOpen, stepFrame, selectClip, visibleClips]);

  const modeSwitcher = (
    <div
      role="tablist"
      aria-label="Studio Mode"
      className="inline-flex items-center rounded-lg border border-amber-300/25 bg-slate-950/75 p-0.5 text-xs font-bold"
    >
      <button
        type="button"
        role="tab"
        aria-selected={studioMode === 'basketball'}
        onClick={() => setStudioMode('basketball')}
        className={`rounded-md px-2.5 py-1 transition-colors whitespace-nowrap ${
          studioMode === 'basketball'
            ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-slate-950 shadow-sm'
            : 'text-slate-300 hover:text-amber-100'
        }`}
      >
        Basketball Studio
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={studioMode === 'shonen'}
        onClick={() => setStudioMode('shonen')}
        className={`rounded-md px-2.5 py-1 transition-colors whitespace-nowrap ${
          studioMode === 'shonen'
            ? 'bg-gradient-to-r from-orange-500 to-rose-500 text-slate-950 shadow-sm'
            : 'text-slate-300 hover:text-amber-100'
        }`}
      >
        Shonen Combat
      </button>
    </div>
  );

  if (studioMode === 'shonen') {
    return <CombatStudioView modeSwitcher={modeSwitcher} />;
  }

  const unityButtonLabel =
    categoryFilter === 'all'
      ? `Unity: All ${visibleClips.length}`
      : `Unity: ${activeCategory.shortLabel} (${visibleClips.length})`;
  const blenderButtonLabel =
    categoryFilter === 'all'
      ? `GLB/Py: All ${visibleClips.length}`
      : `GLB/Py: ${activeCategory.shortLabel} (${visibleClips.length})`;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#182338] text-amber-50">
      {/* 100% Full-Bleed 3D Arena Viewport */}
      <div className="absolute inset-0">
        <Viewport3D
          ref={viewportRef}
          clip={activeClip}
          tuning={tuning}
          viewOpts={viewOpts}
          isPlaying={isPlaying}
          speed={speed}
          loop={loop}
          scrubTime={scrubTime}
          scrubNonce={scrubNonce}
          cameraPreset={cameraPreset}
          cameraNonce={cameraNonce}
          onTimeUpdate={handleTimeUpdate}
        />
      </div>

      {/* Top Navigation Bar — Clean 3-Zone NBA Broadcast Contract */}
      <header className="pointer-events-auto relative z-20 border-b border-amber-300/20 bg-[#152036]/92 backdrop-blur-md shadow-lg shadow-slate-950/30">
        <div className="h-[2px] w-full bg-gradient-to-r from-orange-600 via-amber-400 to-orange-500" />
        <div className="flex items-center justify-between gap-6 px-6 py-2.5">
          {/* Zone 1: Brand Lockup + Top-Level Mode Switcher */}
          <div className="flex items-center gap-4 shrink-0">
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                handleSelectCamera('broadcast');
              }}
              className="inline-flex items-center gap-2.5 font-display text-2xl font-bold tracking-tight text-amber-50 whitespace-nowrap shrink-0 hover:text-amber-200 transition-colors"
            >
              <BasketballMark />
              <span>CourtRig</span>
            </a>
            {modeSwitcher}
          </div>

          {/* Zone 2: 5 Concise Single-Line Category Quick Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-slate-300">
            {(
              [
                { id: 'forms', label: 'Shooting Forms' },
                { id: 'jumpshot', label: 'Jump Shots' },
                { id: 'standing', label: 'Standing' },
                { id: 'dribble', label: 'Dribbling' },
                { id: 'dunk', label: 'Dunks & Layups' },
              ] as const
            ).map((navItem) => {
              const isCurrent =
                dockTab === 'animations' &&
                (navItem.id === 'dunk'
                  ? categoryFilter === 'dunk' || categoryFilter === 'layup'
                  : categoryFilter === navItem.id);
              return (
                <button
                  key={navItem.id}
                  type="button"
                  onClick={() => selectCategory(navItem.id, true)}
                  className={`whitespace-nowrap shrink-0 transition-colors hover:text-amber-100 ${
                    isCurrent
                      ? 'text-amber-300 underline decoration-orange-500 underline-offset-8 decoration-2'
                      : ''
                  }`}
                >
                  {navItem.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary CTA */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setExportOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-orange-500 to-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:from-orange-400 hover:to-amber-400 transition-all shadow-md shadow-orange-500/25 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
            >
              <Download className="h-3.5 w-3.5" />
              Export Pack
            </button>
          </div>
        </div>
      </header>

      {/* Unobtrusive Top-Left Courtside Broadcast Readout */}
      <div className="pointer-events-none absolute left-5 top-[66px] z-10 max-w-md rounded-xl border border-amber-200/18 bg-[#152036]/76 backdrop-blur-md px-4 py-3 shadow-xl">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-amber-50 leading-none">
          {activeClip.title}
        </h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-amber-200/90 font-mono-tabular">
          <span>{activeClip.gameTag}</span>
          <span className="text-amber-300/40" aria-hidden="true">
            ·
          </span>
          <span>
            {totalFrames + 1}f @ {tuning.exportFps}fps
          </span>
          <span className="text-amber-300/40" aria-hidden="true">
            ·
          </span>
          <span>{tuning.rootMotion ? 'Root Motion' : 'In-Place'}</span>
          {activeClip.verticalApexCm > 0 && (
            <>
              <span className="text-amber-300/40" aria-hidden="true">
                ·
              </span>
              <span>
                {Math.round(activeClip.verticalApexCm * tuning.explosiveness)} cm apex
              </span>
            </>
          )}
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-200/90 max-w-sm hidden sm:block">
          {activeClip.summary}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-semibold">
          <span className={inContact ? 'text-orange-400' : 'text-amber-300'}>
            {activeClip.category === 'jumpshot' && footworkLabel
              ? `Shot Cue: ${footworkLabel}`
              : activeClip.category === 'dribble' && footworkLabel
              ? `Move: ${footworkLabel}`
              : (activeClip.category === 'layup' || activeClip.category === 'dunk') && footworkLabel
              ? `Footwork: ${footworkLabel}`
              : `Phase: ${phaseLabel}`}
          </span>
          {inContact && (
            <>
              <span className="text-amber-300/45" aria-hidden="true">
                ·
              </span>
              <span className="text-orange-400">
                {activeClip.category === 'jumpshot'
                  ? 'Release Window'
                  : activeClip.category === 'dribble'
                  ? 'Crossover Peak'
                  : activeClip.category === 'dunk'
                  ? 'Rim Slam Window'
                  : activeClip.category === 'layup'
                  ? 'Glass Release'
                  : 'Contact Window'}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Download Confirmation Toast */}
      {downloadToast && (
        <div className="pointer-events-auto fixed top-[66px] right-5 z-30 max-w-sm rounded-xl border border-amber-300/45 bg-[#192744]/95 backdrop-blur-md px-4 py-3 text-xs text-amber-100 shadow-2xl">
          {downloadToast}
        </div>
      )}

      {/* Unified Collapsible Courtside Control Dock */}
      <motion.div
        initial={false}
        animate={{ y: dockCollapsed ? dockBodyHeight : 0 }}
        transition={dockSpring}
        className="pointer-events-auto fixed bottom-3.5 inset-x-0 mx-auto z-20 w-[min(1180px,96vw)] will-change-transform"
      >
        {/* Collapse / Expand Handle */}
        <div className="flex justify-center">
          <motion.button
            type="button"
            onClick={() => setDockCollapsed((c) => !c)}
            aria-expanded={!dockCollapsed}
            whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
            transition={dockSpring}
            className="inline-flex items-center gap-1.5 rounded-t-lg border border-b-0 border-amber-200/20 bg-[#17233B]/94 backdrop-blur-md px-4 py-1 text-[11px] font-semibold text-amber-200 hover:text-amber-50 transition-colors whitespace-nowrap"
          >
            <motion.span
              initial={false}
              animate={{ rotate: dockCollapsed ? 180 : 0 }}
              transition={dockSpring}
              className="inline-flex"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </motion.span>
            {dockCollapsed ? 'Show Playbook (H)' : 'Hide Playbook (H)'}
          </motion.button>
        </div>

        {/* Dock Body */}
        <motion.div
          ref={dockBodyRef}
          initial={false}
          animate={{
            opacity: dockCollapsed ? 0.45 : 1,
            scale: dockCollapsed ? 0.992 : 1,
          }}
          transition={dockSpring}
          aria-hidden={dockCollapsed}
          className={`overflow-hidden rounded-2xl border border-amber-200/20 bg-[#162138]/93 backdrop-blur-md shadow-2xl shadow-slate-950/50 origin-top ${
            dockCollapsed ? 'pointer-events-none' : ''
          }`}
        >
          <div className="h-[2px] w-full bg-gradient-to-r from-orange-600 via-amber-400 to-orange-500" />
          <div className="px-4 py-3">
            {/* Row 1: Shot-Clock Scrubber & Transport Controls */}
            <div className="flex flex-wrap items-center gap-3 pb-3 border-b border-amber-200/12">
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => stepFrame(-1)}
                  aria-label="Previous frame"
                  title="Previous frame (Left Arrow)"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-200/15 bg-[#202F4D] text-amber-100 hover:bg-[#293C61] hover:text-white transition-colors"
                >
                  <SkipBack className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  aria-label={isPlaying ? 'Pause animation' : 'Play animation'}
                  title="Play / Pause (Space)"
                  className="flex h-8 w-10 items-center justify-center rounded-lg bg-gradient-to-r from-orange-500 to-amber-500 text-slate-950 hover:from-orange-400 hover:to-amber-400 transition-all shadow-sm shadow-orange-500/30"
                >
                  {isPlaying ? (
                    <Pause className="h-4 w-4 fill-current" />
                  ) : (
                    <Play className="h-4 w-4 fill-current" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => stepFrame(1)}
                  aria-label="Next frame"
                  title="Next frame (Right Arrow)"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-200/15 bg-[#202F4D] text-amber-100 hover:bg-[#293C61] hover:text-white transition-colors"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setLoop((l) => !l)}
                  aria-label="Toggle loop"
                  title="Toggle loop"
                  className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                    loop
                      ? 'border-orange-400/70 bg-orange-500/20 text-amber-300'
                      : 'border-amber-200/15 bg-[#202F4D] text-slate-300 hover:text-amber-50'
                  }`}
                >
                  <Repeat className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Scrubber with Biomechanical Phase Segments & Clickable Step Ticks */}
              <div className="relative flex-1 min-w-[200px] flex flex-col justify-center">
                <div className="relative h-5 flex items-center">
                  <div className="pointer-events-none absolute inset-x-0 h-1.5 rounded-full overflow-hidden flex bg-amber-100/15">
                    {activeClip.phases.map((p) => {
                      const widthPct = (p.end - p.start) * 100;
                      const bg =
                        p.id === 'contact'
                          ? 'bg-orange-500'
                          : p.id === 'explode'
                          ? 'bg-amber-400'
                          : p.id === 'load'
                          ? 'bg-sky-400/65'
                          : 'bg-slate-400/45';
                      return (
                        <div
                          key={p.id}
                          style={{ width: `${widthPct}%` }}
                          className={`h-full ${bg}`}
                        />
                      );
                    })}
                  </div>
                  {activeClip.footwork &&
                    activeClip.footwork
                      .filter((fw) => fw.id !== 'liftoff')
                      .map((fw, idx) => {
                        const dotColor =
                          fw.stepNumber === 0 || fw.id === 'move'
                            ? 'bg-sky-300'
                            : fw.stepNumber === 1 || fw.id === 'bounce'
                            ? 'bg-amber-300'
                            : fw.stepNumber === 2 || fw.id === 'burst'
                            ? 'bg-orange-400'
                            : fw.id === 'release' || fw.id === 'slam'
                            ? 'bg-amber-100'
                            : 'bg-slate-200';
                        return (
                          <span
                            key={`${fw.id}-${idx}`}
                            style={{ left: `${fw.t * 100}%` }}
                            className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 h-2.5 w-[2px] ${dotColor} z-10`}
                          />
                        );
                      })}
                  <input
                    type="range"
                    min={0}
                    max={1000}
                    value={Math.round(normalizedTime * 1000)}
                    onChange={(e) => handleScrub(Number(e.target.value) / 1000)}
                    aria-label="Animation timeline scrubber"
                    className="studio-slider relative z-20 w-full"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular">
                  <span className="shrink-0 text-amber-300 font-medium">
                    Frame {String(currentFrame).padStart(2, '0')} / {totalFrames}
                  </span>
                  {activeClip.footwork && (
                    <div className="hidden sm:flex items-center gap-2.5 overflow-hidden">
                      {activeClip.footwork
                        .filter(
                          (fw) =>
                            fw.id === 'dribble' ||
                            fw.id === 'gather' ||
                            fw.id === 'step1' ||
                            fw.id === 'step2' ||
                            fw.id === 'release' ||
                            fw.id === 'slam' ||
                            fw.id === 'move' ||
                            fw.id === 'bounce' ||
                            fw.id === 'burst',
                        )
                        .map((fw, idx) => {
                          const tag = tuning.mirror
                            ? fw.shortTag
                                .replace('·L', '·__R__')
                                .replace('·R', '·L')
                                .replace('·__R__', '·R')
                            : fw.shortTag;
                          const isNear = Math.abs(normalizedTime - fw.t) < 0.055;
                          return (
                            <button
                              key={`${fw.id}-${idx}`}
                              type="button"
                              onClick={() => handleScrub(fw.t)}
                              title={`Jump to ${fw.label}`}
                              className={`text-[10px] transition-colors whitespace-nowrap ${
                                isNear
                                  ? 'text-orange-400 font-bold'
                                  : 'text-slate-300 hover:text-amber-100'
                              }`}
                            >
                              {tag}
                            </button>
                          );
                        })}
                    </div>
                  )}
                  <span className="shrink-0 text-amber-200/90">
                    {currentSeconds.toFixed(2)}s / {activeClip.durationSec.toFixed(2)}s
                  </span>
                </div>
              </div>

              {/* Speed Selector */}
              <div className="flex items-center gap-1 rounded-lg bg-[#101A2E] p-1 border border-amber-200/12 shrink-0">
                {SPEED_OPTIONS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setSpeed(spd)}
                    className={`px-2 py-1 text-[11px] font-mono-tabular font-semibold rounded-md transition-colors whitespace-nowrap ${
                      speed === spd
                        ? 'bg-orange-500 text-slate-950'
                        : 'text-slate-300 hover:text-amber-100'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>

            {/* Row 2: Dock Tabs + Contextual Category Download Buttons */}
            <div className="pt-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-1 rounded-lg bg-[#101A2E] p-1 border border-amber-200/12">
                  <button
                    type="button"
                    onClick={() => setDockTab('animations')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      dockTab === 'animations'
                        ? 'bg-[#26385B] text-amber-50'
                        : 'text-slate-300 hover:text-amber-100'
                    }`}
                  >
                    Playbook ({ANIMATION_CLIPS.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDockTab('tuning')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      dockTab === 'tuning'
                        ? 'bg-[#26385B] text-amber-50'
                        : 'text-slate-300 hover:text-amber-100'
                    }`}
                  >
                    Rig &amp; Tuning
                  </button>
                  <button
                    type="button"
                    onClick={() => setDockTab('view')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      dockTab === 'view'
                        ? 'bg-[#26385B] text-amber-50'
                        : 'text-slate-300 hover:text-amber-100'
                    }`}
                  >
                    Camera &amp; Court
                  </button>
                </div>

                {/* Direct 1-Click Category Downloads (Dynamically Matches Active Category!) */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadCategoryUnityPack}
                    disabled={downloadingUnityZip}
                    title={`Download Unity 1:1 Pack (.zip) containing only ${activeCategory.label} (${visibleClips.length} clips)`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-orange-500 to-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:from-orange-400 hover:to-amber-400 transition-all shadow-sm shadow-orange-500/25 disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-300"
                  >
                    <Box className="h-3.5 w-3.5 shrink-0" />
                    {downloadingUnityZip ? 'Packing Unity...' : unityButtonLabel}
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadCategoryBlenderPack}
                    disabled={downloadingBlenderZip}
                    title={`Download Blender .py, .bvh & .glb ZIP containing only ${activeCategory.label} (${visibleClips.length} clips)`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300/25 bg-[#202F4D] px-3 py-1.5 text-xs font-semibold text-amber-100 hover:border-orange-400/70 hover:bg-[#293D63] transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-orange-400"
                  >
                    <Archive className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                    {downloadingBlenderZip ? 'Packing ZIP...' : blenderButtonLabel}
                  </button>
                </div>
              </div>

              {/* Tab 1: Basketball Category Strip + Clip Playbook Cards */}
              {dockTab === 'animations' && (
                <div className="space-y-2">
                  {/* Category Filter Bar */}
                  <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[#101A2E] p-1 border border-amber-200/12">
                    {CLIP_CATEGORIES.map((cat) => {
                      const isActiveCat = categoryFilter === cat.id;
                      const count = categoryCounts[cat.id];
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setCategoryFilter(cat.id)}
                          className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                            isActiveCat
                              ? 'bg-orange-500 text-slate-950 shadow-sm shadow-orange-500/30'
                              : 'text-slate-300 hover:bg-amber-200/10 hover:text-amber-50'
                          }`}
                        >
                          {cat.id === 'all' ? 'All' : cat.shortLabel}{' '}
                          <span
                            className={`font-mono-tabular ${
                              isActiveCat ? 'text-slate-900/80' : 'text-amber-300/75'
                            }`}
                          >
                            ({count})
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Playbook Clip Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 max-h-[148px] overflow-y-auto pr-0.5">
                    {visibleClips.map((clip) => {
                      const isActive = clip.id === activeClip.id;
                      const isStanding = clip.id.startsWith('standing_');
                      const isForm = clip.id.startsWith('form_');
                      const catLabel =
                        clip.category === 'jumpshot'
                          ? isForm
                            ? 'Shooting Form'
                            : 'Jump Shot'
                          : clip.category === 'dribble'
                          ? 'Dribble'
                          : clip.category === 'dunk'
                          ? isStanding
                            ? clip.id.includes('_2h_')
                              ? 'Stand 2H Dunk'
                              : 'Stand 1H Dunk'
                            : clip.id.includes('_2h_')
                            ? '2H Dunk'
                            : '1H Dunk'
                          : clip.category === 'layup'
                          ? isStanding
                            ? 'Stand Layup'
                            : 'Layup'
                          : clip.category === 'block'
                          ? 'Block'
                          : 'Steal';
                      return (
                        <button
                          key={clip.id}
                          type="button"
                          onClick={() => selectClip(clip.id)}
                          className={`flex flex-col items-start rounded-xl border px-3 py-2 text-left transition-all ${
                            isActive
                              ? 'border-orange-400 bg-gradient-to-br from-orange-500/28 via-amber-500/15 to-[#20304D] text-amber-50 shadow-sm shadow-orange-500/20'
                              : 'border-amber-200/12 bg-[#1E2C47] text-slate-100 hover:border-amber-300/45 hover:bg-[#26385B]'
                          }`}
                        >
                          <span className="text-xs font-bold truncate w-full">
                            {clip.shortTitle}
                          </span>
                          <span
                            className={`mt-0.5 text-[11px] font-mono-tabular truncate w-full ${
                              isActive ? 'text-amber-200' : 'text-slate-300'
                            }`}
                          >
                            {catLabel} · {clip.durationSec.toFixed(2)}s
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Tab 2: Live Biomechanics & Export Tuning */}
              {dockTab === 'tuning' && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-center py-1">
                  {/* Root Motion Mode */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-semibold text-amber-200/85">
                      Motion Translation
                    </span>
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#101A2E] p-1 border border-amber-200/12">
                      <button
                        type="button"
                        onClick={() => setTuning((t) => ({ ...t, rootMotion: true }))}
                        className={`py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                          tuning.rootMotion
                            ? 'bg-orange-500 text-slate-950'
                            : 'text-slate-300 hover:text-amber-100'
                        }`}
                      >
                        Root Motion
                      </button>
                      <button
                        type="button"
                        onClick={() => setTuning((t) => ({ ...t, rootMotion: false }))}
                        className={`py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                          !tuning.rootMotion
                            ? 'bg-orange-500 text-slate-950'
                            : 'text-slate-300 hover:text-amber-100'
                        }`}
                      >
                        In-Place
                      </button>
                    </div>
                  </div>

                  {/* Mirror Handedness */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-semibold text-amber-200/85">
                      Dominant Hand Mirror
                    </span>
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#101A2E] p-1 border border-amber-200/12">
                      <button
                        type="button"
                        onClick={() => setTuning((t) => ({ ...t, mirror: false }))}
                        className={`py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                          !tuning.mirror
                            ? 'bg-[#26385B] text-amber-50'
                            : 'text-slate-300 hover:text-amber-100'
                        }`}
                      >
                        Standard
                      </button>
                      <button
                        type="button"
                        onClick={() => setTuning((t) => ({ ...t, mirror: true }))}
                        className={`py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                          tuning.mirror
                            ? 'bg-[#26385B] text-amber-50'
                            : 'text-slate-300 hover:text-amber-100'
                        }`}
                      >
                        Mirrored
                      </button>
                    </div>
                  </div>

                  {/* Explosiveness / Verticality Scale */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-amber-200/85">Explosiveness</span>
                      <span className="font-mono-tabular font-semibold text-amber-300">
                        {Math.round(tuning.explosiveness * 100)}%
                      </span>
                    </div>
                    <div className="flex h-[34px] items-center rounded-lg bg-[#101A2E] px-3 border border-amber-200/12">
                      <input
                        type="range"
                        min={75}
                        max={125}
                        step={5}
                        value={Math.round(tuning.explosiveness * 100)}
                        onChange={(e) =>
                          setTuning((t) => ({
                            ...t,
                            explosiveness: Number(e.target.value) / 100,
                          }))
                        }
                        aria-label="Explosiveness scale"
                        className="studio-slider w-full"
                      />
                    </div>
                  </div>

                  {/* Export Bake Frame Rate */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-semibold text-amber-200/85">
                      Export Bake Rate
                    </span>
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#101A2E] p-1 border border-amber-200/12">
                      {([60, 30] as const).map((fps) => (
                        <button
                          key={fps}
                          type="button"
                          onClick={() => setTuning((t) => ({ ...t, exportFps: fps }))}
                          className={`py-1.5 text-xs font-mono-tabular font-semibold rounded-md transition-colors whitespace-nowrap ${
                            tuning.exportFps === fps
                              ? 'bg-[#26385B] text-amber-50'
                              : 'text-slate-300 hover:text-amber-100'
                          }`}
                        >
                          {fps} fps
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Tab 3: Camera Presets & Rig Overlays */}
              {dockTab === 'view' && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {CAMERA_LABELS.map((cam) => (
                      <button
                        key={cam.id}
                        type="button"
                        onClick={() => handleSelectCamera(cam.id)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                          cameraPreset === cam.id
                            ? 'border-orange-400 bg-orange-500/20 text-amber-200'
                            : 'border-amber-200/14 bg-[#1E2C47] text-slate-200 hover:bg-[#26385B] hover:text-amber-50'
                        }`}
                      >
                        {cam.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setViewOpts((v) => ({
                          ...v,
                          showBones: !v.showBones,
                          xrayBones: v.showBones ? false : v.xrayBones,
                        }))
                      }
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                        viewOpts.showBones
                          ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
                          : 'border-amber-200/14 bg-[#1E2C47] text-slate-300 hover:text-amber-50'
                      }`}
                    >
                      Rig Bones
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setViewOpts((v) => ({
                          ...v,
                          showBones: true,
                          xrayBones: !v.xrayBones,
                        }))
                      }
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                        viewOpts.xrayBones
                          ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
                          : 'border-amber-200/14 bg-[#1E2C47] text-slate-300 hover:text-amber-50'
                      }`}
                    >
                      Skeleton Only
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewOpts((v) => ({ ...v, showTrail: !v.showTrail }))}
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                        viewOpts.showTrail
                          ? 'border-orange-400/70 bg-orange-500/20 text-amber-200'
                          : 'border-amber-200/14 bg-[#1E2C47] text-slate-300 hover:text-amber-50'
                      }`}
                    >
                      Hand Arc
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewOpts((v) => ({ ...v, showHitbox: !v.showHitbox }))}
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                        viewOpts.showHitbox
                          ? 'border-orange-400/70 bg-orange-500/20 text-amber-200'
                          : 'border-amber-200/14 bg-[#1E2C47] text-slate-300 hover:text-amber-50'
                      }`}
                    >
                      Hitbox
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewOpts((v) => ({ ...v, showContext: !v.showContext }))}
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                        viewOpts.showContext
                          ? 'border-amber-300/45 bg-[#2A3E63] text-amber-50'
                          : 'border-amber-200/14 bg-[#1E2C47] text-slate-300 hover:text-amber-50'
                      }`}
                    >
                      Ball &amp; Rim
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </motion.div>
      </motion.div>

      {/* Unity & Blender Category Export Modal */}
      <ExportModal
        isOpen={exportOpen}
        onClose={() => setExportOpen(false)}
        activeClip={activeClip}
        activeCategoryId={categoryFilter}
        tuning={tuning}
        onExportGLB={handleExportGLB}
        onExportClipsGLB={handleExportClipsGLB}
        onExportUnityClipsGLB={handleExportUnityClipsGLB}
      />
    </div>
  );
}
