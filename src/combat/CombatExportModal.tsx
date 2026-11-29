import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FileJson,
  Package,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import { triggerFileDownload } from '../animation/exporters';
import {
  COMBAT_CATEGORIES,
  COMBAT_CLIPS,
  getCombatCategoryDef,
  getCombatClipsByCategory,
} from './combatClips';
import {
  buildShonenCombatZip,
  buildTimingSidecar,
  generateCombatIntegrationSnippet,
  generateShonenBlenderScript,
  generateShonenQAReport,
  generateShonenUnityImporterCs,
  generateShonenWarpDriverCs,
} from './combatExporter';
import {
  CombatCategoryId,
  CombatClipSpec,
  CombatTuningOptions,
  ComboContinuityMode,
} from './combatRigSpec';
import { auditAllCombatClips, solveCombatClipTrack } from './combatSolver';

type ExportScope = 'activeCombo' | 'current' | 'category' | 'custom' | 'all';

interface CombatExportModalProps {
  open: boolean;
  onClose: () => void;
  activeClip: CombatClipSpec;
  activeCategory: CombatCategoryId;
  activeComboClips?: CombatClipSpec[];
  activeComboLabel?: string;
  customComboClips: CombatClipSpec[];
  tuning: CombatTuningOptions;
  continuityMode?: ComboContinuityMode;
  onToast: (message: string) => void;
}

export const CombatExportModal: React.FC<CombatExportModalProps> = ({
  open,
  onClose,
  activeClip,
  activeCategory,
  activeComboClips = [],
  activeComboLabel,
  customComboClips,
  tuning,
  continuityMode = 'adaptive',
  onToast,
}) => {
  const hasActiveCombo = activeComboClips.length > 1;
  const [scope, setScope] = useState<ExportScope>(
    hasActiveCombo
      ? 'activeCombo'
      : customComboClips.length > 1
        ? 'custom'
        : activeCategory === 'all'
          ? 'all'
          : 'category',
  );
  const [selectedCategory, setSelectedCategory] = useState<CombatCategoryId>(
    activeCategory === 'all' ? 'zclassic' : activeCategory,
  );
  const [busy, setBusy] = useState(false);
  const [showQA, setShowQA] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (activeComboClips.length > 1) {
      setScope('activeCombo');
    } else if (scope === 'activeCombo') {
      setScope('current');
    }
  }, [open, activeComboClips.length]);

  const clipsForScope = useMemo<CombatClipSpec[]>(() => {
    if (scope === 'activeCombo' && activeComboClips.length > 0) return activeComboClips;
    if (scope === 'current') return [activeClip];
    if (scope === 'custom' && customComboClips.length > 0) return customComboClips;
    if (scope === 'category') return getCombatClipsByCategory(selectedCategory);
    return COMBAT_CLIPS;
  }, [scope, activeComboClips, activeClip, customComboClips, selectedCategory]);

  const scopeMeta = useMemo(() => {
    if (scope === 'activeCombo' && activeComboClips.length > 0) {
      const cleanLabel = activeComboLabel || `${activeClip.shortTitle} Combo`;
      const slug =
        cleanLabel
          .replace(/[^A-Za-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '') || `ActiveCombo_${activeComboClips.length}Clips`;
      return {
        label: `${cleanLabel} (${activeComboClips.length} clips)`,
        slug,
      };
    }
    if (scope === 'current') {
      return { label: activeClip.title, slug: activeClip.clipName };
    }
    if (scope === 'custom' && customComboClips.length > 0) {
      return {
        label: `Custom Combo (${customComboClips.length} hits)`,
        slug: `CustomCombo_${customComboClips.length}Hits`,
      };
    }
    if (scope === 'category') {
      const cat = getCombatCategoryDef(selectedCategory);
      return { label: cat.label, slug: cat.fileSlug };
    }
    return {
      label: `All ${COMBAT_CLIPS.length} Shonen Combat Clips`,
      slug: `All${COMBAT_CLIPS.length}_ShonenCombatLibrary`,
    };
  }, [scope, activeComboClips, activeComboLabel, activeClip, customComboClips, selectedCategory]);

  const audits = useMemo(() => {
    if (!open) return [];
    const all = auditAllCombatClips(COMBAT_CLIPS, tuning);
    const idSet = new Set(clipsForScope.map((c) => c.id));
    return all.filter((a) => idSet.has(a.clipId));
  }, [open, clipsForScope, tuning]);

  const passCount = audits.filter((a) => a.passed).length;

  if (!open) return null;

  const stanceTag = tuning.mirror ? 'Southpaw' : 'Orthodox';

  const handleDownloadPrimaryZip = () => {
    if (busy) return;
    setBusy(true);
    try {
      const zipBlob = buildShonenCombatZip(
        clipsForScope,
        COMBAT_CLIPS,
        tuning,
        scopeMeta.label,
        scopeMeta.slug,
        continuityMode,
      );
      const filename = `CourtRig_ShonenCombat_${scopeMeta.slug}_${stanceTag}_60fps.zip`;
      triggerFileDownload(zipBlob, filename, 'application/zip');
      onToast(
        `Exported ${filename} (${clipsForScope.length} clips — run 01_Blender_Export_ShonenCombat_FBX.py in Blender to generate per-clip Unity Humanoid FBXs).`,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadPythonOnly = () => {
    const tracks = clipsForScope.map((c) => solveCombatClipTrack(c, COMBAT_CLIPS, tuning));
    const py = generateShonenBlenderScript(tracks, tuning, scopeMeta.slug);
    triggerFileDownload(py, `01_Blender_Export_${scopeMeta.slug}.py`, 'text/x-python');
    onToast(`Downloaded Blender 52-bone T-Pose FBX script for ${clipsForScope.length} clip(s).`);
  };

  const handleDownloadTimingJson = () => {
    const track = solveCombatClipTrack(activeClip, COMBAT_CLIPS, tuning);
    const sidecar = buildTimingSidecar(track, tuning);
    triggerFileDownload(
      `${JSON.stringify(sidecar, null, 2)}\n`,
      `${activeClip.clipName}.json`,
      'application/json',
    );
    onToast(`Downloaded timing sidecar ${activeClip.clipName}.json`);
  };

  const handleDownloadImporterCs = () => {
    triggerFileDownload(
      generateShonenUnityImporterCs(),
      'ShonenCombatUnityImporter.cs',
      'text/plain',
    );
    onToast('Downloaded folder-scoped ShonenCombatUnityImporter.cs');
  };

  const handleDownloadWarpDriverCs = () => {
    triggerFileDownload(
      generateShonenWarpDriverCs(),
      'ShonenWarpChoreographyDriver.cs',
      'text/plain',
    );
    onToast('Downloaded Unity 6 runtime ShonenWarpChoreographyDriver.cs (teleports, sky launches, & katana socket).');
  };

  const handleDownloadSnippet = () => {
    const tracks = clipsForScope.map((c) => solveCombatClipTrack(c, COMBAT_CLIPS, tuning));
    triggerFileDownload(
      generateCombatIntegrationSnippet(tracks, tuning),
      'CombatIntegration_Snippet.txt',
      'text/plain',
    );
    onToast('Downloaded Unity 6 Animancer MeleeStyle & CombatHeavyTiming snippet.');
  };

  const handleDownloadQA = () => {
    triggerFileDownload(
      generateShonenQAReport(clipsForScope, COMBAT_CLIPS, tuning),
      `SHONEN_COMBAT_QA_${scopeMeta.slug}.txt`,
      'text/plain',
    );
    onToast('Downloaded 5-point Shonen Combat QA report.');
  };

  const cliCommand = 'blender --background --python 01_Blender_Export_ShonenCombat_FBX.py';
  const handleCopyCli = () => {
    navigator.clipboard?.writeText(cliCommand).catch(() => {});
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-amber-400/25 bg-[#121626] text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-amber-400/20 bg-[#171d32] px-6 py-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-400">
              <Package className="h-3.5 w-3.5" />
              Unity 6 Animancer + Humanoid Pipeline
            </div>
            <h2 className="mt-0.5 text-xl font-bold text-amber-50">
              Shonen Combat Export — Blender T-Pose FBX Pack
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 bg-slate-800/80 p-2 text-slate-300 hover:bg-slate-700 hover:text-white"
            aria-label="Close export modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Architecture Guarantee Strip */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/25 p-3">
              <div className="text-xs font-bold text-emerald-300">
                52-Bone Mixamo Humanoid Armature
              </div>
              <p className="mt-1 text-xs text-slate-300">
                22 body + all 30 finger bones rooted directly at{' '}
                <code className="text-amber-300">mixamorig:Hips</code>. True Palms-Down T-Pose rest
                pose. No Ball bone, no floor Root, no dummy Frame 0.
              </p>
            </div>
            <div className="rounded-xl border border-amber-500/25 bg-amber-950/20 p-3">
              <div className="text-xs font-bold text-amber-300">
                One Armature FBX Per Clip + Timing JSON
              </div>
              <p className="mt-1 text-xs text-slate-300">
                Pure +90° X matrix transform (<code className="text-amber-200">det=+1</code>),
                in-place root lock, <code className="text-amber-200">hasTranslationDoF = true</code>
                , zero AnimationEvents, plus studio <code className="text-amber-200">.blend</code>.
              </p>
            </div>
          </div>

          {/* Scope Picker */}
          <div className="rounded-xl border border-slate-700/80 bg-[#171d32] p-4">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
              1. Select Clips to Export
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-5">
              {(
                [
                  {
                    id: 'activeCombo',
                    label: 'Active Combo',
                    sub: hasActiveCombo ? `${activeComboClips.length} clips` : 'None active',
                    disabled: !hasActiveCombo,
                  },
                  { id: 'current', label: 'Current Clip', sub: '1 clip' },
                  {
                    id: 'category',
                    label: 'Category Pack',
                    sub: `${getCombatClipsByCategory(selectedCategory).length} clips`,
                  },
                  {
                    id: 'custom',
                    label: 'Custom Combo',
                    sub: `${customComboClips.length} clips`,
                    disabled: customComboClips.length === 0,
                  },
                  { id: 'all', label: 'Full Library', sub: `${COMBAT_CLIPS.length} clips` },
                ] as const
              ).map((opt) => {
                const disabled = 'disabled' in opt && opt.disabled;
                const active = scope === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => setScope(opt.id)}
                    className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                      active
                        ? 'border-amber-400 bg-amber-500/15 text-amber-100'
                        : disabled
                          ? 'cursor-not-allowed border-slate-800 bg-slate-900/50 text-slate-600'
                          : 'border-slate-700 bg-slate-900/60 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <div className="text-xs font-bold">{opt.label}</div>
                    <div className="text-[11px] opacity-75">{opt.sub}</div>
                  </button>
                );
              })}
            </div>

            {scope === 'category' && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {COMBAT_CATEGORIES.filter((c) => c.id !== 'all').map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      selectedCategory === cat.id
                        ? 'border-orange-400 bg-orange-500/20 text-orange-200'
                        : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {cat.shortLabel} ({getCombatClipsByCategory(cat.id).length})
                  </button>
                ))}
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3 text-xs text-slate-300">
              <span>
                Active Tuning:{' '}
                <strong className="text-amber-300">{stanceTag}</strong> · Speed{' '}
                <strong className="text-amber-300">{tuning.attackSpeed.toFixed(2)}x</strong> ·
                Hit-Stop <strong className="text-amber-300">{tuning.impactHoldFrames}f</strong> ·
                Coil <strong className="text-amber-300">{tuning.anticipationCoil.toFixed(2)}x</strong>
              </span>
              <span className="font-mono text-emerald-400">
                QA: {passCount}/{audits.length} PASSED
              </span>
            </div>
          </div>

          {/* Primary CTA Card */}
          <div className="rounded-xl border border-orange-500/40 bg-gradient-to-br from-orange-950/35 via-[#1a1f36] to-[#171d32] p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-sm font-bold text-amber-100">
                  Blender Auto-Export → Per-Clip Humanoid FBX + Timing JSON Pack (.zip)
                </div>
                <p className="mt-1 text-xs text-slate-300">
                  Includes <code className="text-amber-200">01_Blender_Export_ShonenCombat_FBX.py</code>,{' '}
                  <code className="text-amber-200">timing/*.json</code> ({clipsForScope.length} files w/ Unity warp & sky-launch choreography),{' '}
                  <code className="text-amber-200">ShonenCombatUnityImporter.cs</code>,{' '}
                  <code className="text-amber-200">ShonenWarpChoreographyDriver.cs</code>,{' '}
                  <code className="text-amber-200">CombatIntegration_Snippet.txt</code>, and QA Report.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleDownloadPrimaryZip}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-5 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-orange-500/25 hover:from-orange-400 hover:to-amber-400 disabled:opacity-60"
              >
                <Download className="h-4 w-4" />
                {busy ? 'Packaging...' : `Download Pack (${clipsForScope.length})`}
              </button>
            </div>

            {/* Blender One-Liner */}
            <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-slate-700/80 bg-slate-950/80 px-3 py-2 font-mono text-[11px] text-amber-200">
              <div className="flex items-center gap-2 overflow-x-auto">
                <Terminal className="h-3.5 w-3.5 shrink-0 text-orange-400" />
                <span className="whitespace-nowrap">{cliCommand}</span>
              </div>
              <button
                type="button"
                onClick={handleCopyCli}
                className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
              >
                <Copy className="h-3 w-3" />
                {copiedCmd ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          {/* Individual Utility File Downloads */}
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Individual Assets
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={handleDownloadPythonOnly}
                className="flex items-center gap-2 rounded-lg border border-slate-700 bg-[#171d32] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-amber-400/50 hover:text-amber-200"
              >
                <FileCode2 className="h-3.5 w-3.5 text-orange-400" />
                Blender Export .py
              </button>
              <button
                type="button"
                onClick={handleDownloadTimingJson}
                className="flex items-center gap-2 rounded-lg border border-slate-700 bg-[#171d32] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-amber-400/50 hover:text-amber-200"
              >
                <FileJson className="h-3.5 w-3.5 text-amber-400" />
                Current Timing .json
              </button>
              <button
                type="button"
                onClick={handleDownloadImporterCs}
                className="flex items-center gap-2 rounded-lg border border-slate-700 bg-[#171d32] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-amber-400/50 hover:text-amber-200"
              >
                <FileCode2 className="h-3.5 w-3.5 text-sky-400" />
                Unity Importer .cs
              </button>
              <button
                type="button"
                onClick={handleDownloadWarpDriverCs}
                className="flex items-center gap-2 rounded-lg border border-slate-700 bg-[#171d32] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-amber-400/50 hover:text-amber-200"
              >
                <FileCode2 className="h-3.5 w-3.5 text-cyan-400" />
                Unity Warp Driver .cs
              </button>
              <button
                type="button"
                onClick={handleDownloadSnippet}
                className="flex items-center gap-2 rounded-lg border border-slate-700 bg-[#171d32] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-amber-400/50 hover:text-amber-200"
              >
                <FileCode2 className="h-3.5 w-3.5 text-emerald-400" />
                C# MeleeStyle Snippet
              </button>
              <button
                type="button"
                onClick={handleDownloadQA}
                className="flex items-center gap-2 rounded-lg border border-slate-700 bg-[#171d32] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-amber-400/50 hover:text-amber-200"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                QA Audit .txt
              </button>
              <button
                type="button"
                onClick={() => setShowQA((v) => !v)}
                className="flex items-center justify-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-950/30 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-950/50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {showQA ? 'Hide QA Table' : `Inspect QA (${passCount}/${audits.length})`}
              </button>
            </div>
          </div>

          {/* 5-Point Automated QA Inspector Table */}
          {showQA && (
            <div className="overflow-hidden rounded-xl border border-slate-700 bg-slate-950/75">
              <div className="max-h-56 overflow-y-auto">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="sticky top-0 bg-slate-900 text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Clip</th>
                      <th className="px-2 py-2">Slide</th>
                      <th className="px-2 py-2">Reach</th>
                      <th className="px-2 py-2">Chain</th>
                      <th className="px-2 py-2">Stance</th>
                      <th className="px-2 py-2">Flips</th>
                      <th className="px-2 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {audits.map((r) => (
                      <tr key={r.clipId} className="text-slate-200">
                        <td className="px-3 py-1.5 text-amber-100">{r.clipName}</td>
                        <td className="px-2 py-1.5 text-emerald-300">
                          {r.maxPlantedFootSlideCm.toFixed(2)}cm
                        </td>
                        <td className="px-2 py-1.5">
                          {r.contactReachM > 0 ? `${r.contactReachM.toFixed(2)}m` : 'LOOP'}
                        </td>
                        <td className="px-2 py-1.5">{r.chainContinuityErrorCm.toFixed(2)}cm</td>
                        <td className="px-2 py-1.5">{r.stanceReturnErrorCm.toFixed(2)}cm</td>
                        <td className="px-2 py-1.5">{r.quaternionSignFlips}</td>
                        <td className="px-2 py-1.5 font-bold">
                          <span className={r.passed ? 'text-emerald-400' : 'text-rose-400'}>
                            {r.passed ? 'PASS' : 'WARN'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
