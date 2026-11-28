import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Box,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileCode2,
  FileOutput,
  Layers,
  Package,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  CLIP_CATEGORIES,
  CategoryFilterId,
  getCategoryById,
  getClipsForCategory,
} from '../animation/categories';
import { ANIMATION_CLIPS, auditAllClips } from '../animation/clips';
import {
  buildDownloadAllZip,
  generateBlenderPythonScript,
  generateBVH,
  triggerFileDownload,
} from '../animation/exporters';
import { AnimationClipSpec, TuningOptions } from '../animation/rigSpec';
import { buildUnityPackZip, generatePhysicsQAReportText } from '../animation/unityExporter';
import { generateUnityAnimatorControllerJSON } from '../animation/unityTemplate';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeClip: AnimationClipSpec;
  activeCategoryId: CategoryFilterId;
  tuning: TuningOptions;
  onExportGLB: () => Promise<ArrayBuffer>;
  onExportClipsGLB: (clips: AnimationClipSpec[]) => Promise<ArrayBuffer>;
  onExportUnityClipsGLB: (clips: AnimationClipSpec[]) => Promise<ArrayBuffer>;
}

export function ExportModal({
  isOpen,
  onClose,
  activeClip,
  activeCategoryId,
  tuning,
  onExportGLB,
  onExportClipsGLB,
  onExportUnityClipsGLB,
}: ExportModalProps) {
  const [selectedCategoryId, setSelectedCategoryId] = useState<CategoryFilterId>(activeCategoryId);
  const [copied, setCopied] = useState(false);
  const [glbLoading, setGlbLoading] = useState(false);
  const [zipLoading, setZipLoading] = useState(false);
  const [unityZipLoading, setUnityZipLoading] = useState(false);
  const [unitySingleLoading, setUnitySingleLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [showScriptPreview, setShowScriptPreview] = useState(false);
  const [showAuditReport, setShowAuditReport] = useState(false);

  // Sync default pack scope to whatever category the user is currently browsing when opening modal
  useEffect(() => {
    if (isOpen) {
      setSelectedCategoryId(activeCategoryId);
      setStatusMessage(null);
    }
  }, [isOpen, activeCategoryId]);

  const selectedCategory = useMemo(
    () => getCategoryById(selectedCategoryId),
    [selectedCategoryId],
  );

  const selectedClips = useMemo(
    () => getClipsForCategory(ANIMATION_CLIPS, selectedCategoryId),
    [selectedCategoryId],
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

  const singleClipPy = useMemo(
    () => (isOpen ? generateBlenderPythonScript([activeClip], tuning) : ''),
    [isOpen, activeClip, tuning],
  );

  const allClipAudits = useMemo(
    () => (isOpen ? auditAllClips({ ...tuning, exportFps: 60 }) : []),
    [isOpen, tuning],
  );

  const scopedAudits = useMemo(() => {
    const idSet = new Set(selectedClips.map((c) => c.id));
    return allClipAudits.filter((a) => idSet.has(a.clipId));
  }, [allClipAudits, selectedClips]);

  if (!isOpen) return null;

  const passedCount = scopedAudits.filter((a) => a.passed).length;
  const totalFrames = Math.round(activeClip.durationSec * tuning.exportFps) + 1;
  const tag = `${tuning.mirror ? 'Mirrored_' : ''}${
    tuning.rootMotion ? 'RootMotion' : 'InPlace'
  }_${tuning.exportFps}fps`;
  const unityTag = `${tuning.mirror ? 'Mirrored_' : ''}${
    tuning.rootMotion ? 'RootMotion' : 'InPlace'
  }_60fps`;
  const filenameBase = `${activeClip.blenderName}_${tag}`;
  const isAllScope = selectedCategoryId === 'all';
  const packLabelText = isAllScope
    ? `All ${selectedClips.length} Clips`
    : `${selectedCategory.label} (${selectedClips.length} Clips)`;
  const zipSlug = isAllScope
    ? `All${selectedClips.length}Clips`
    : `${selectedCategory.fileSlug}_${selectedClips.length}Clips`;

  const handleDownloadCategoryUnityPack = async () => {
    try {
      setUnityZipLoading(true);
      const zipBlob = await buildUnityPackZip(
        selectedClips,
        tuning,
        () => onExportUnityClipsGLB(selectedClips),
        selectedCategory.fileSlug,
      );
      const zipName = `CourtRig_Unity_1to1_${zipSlug}_${unityTag}.zip`;
      triggerFileDownload(zipBlob, zipName, 'application/zip');
      setStatusMessage(
        `Downloaded ${zipName} (${selectedClips.length} clips — Zero-Blender native .anim/Prefab/Animator Builder, Test Court, Basketball Controller, FBX importer & QA report).`,
      );
    } catch {
      setStatusMessage('Unable to build the Unity 1:1 Pack right now. Please try again.');
    } finally {
      setUnityZipLoading(false);
    }
  };

  const handleDownloadCategoryZip = async () => {
    try {
      setZipLoading(true);
      const zipBlob = await buildDownloadAllZip(
        selectedClips,
        tuning,
        () => onExportClipsGLB(selectedClips),
        selectedCategory.fileSlug,
      );
      const zipName = `CourtRig_${zipSlug}_${tag}.zip`;
      triggerFileDownload(zipBlob, zipName, 'application/zip');
      setStatusMessage(
        `Downloaded ${zipName} (Master Blender .py, ${selectedClips.length} individual .py, ${selectedClips.length} .bvh, and multi-clip .glb).`,
      );
    } catch {
      setStatusMessage('Unable to assemble the ZIP bundle right now. Please try again.');
    } finally {
      setZipLoading(false);
    }
  };

  const handleDownloadUnitySinglePack = async () => {
    try {
      setUnitySingleLoading(true);
      const zipBlob = await buildUnityPackZip([activeClip], tuning, onExportGLB);
      const zipName = `CourtRig_Unity_1to1_${activeClip.blenderName}_${unityTag}.zip`;
      triggerFileDownload(zipBlob, zipName, 'application/zip');
      setStatusMessage(
        `Downloaded ${zipName} (1:1 Unity pack for ${activeClip.shortTitle} with native .anim builder & Test Court).`,
      );
    } catch {
      setStatusMessage('Unable to build the active clip Unity 1:1 Pack right now. Please try again.');
    } finally {
      setUnitySingleLoading(false);
    }
  };

  const handleDownloadQAReport = () => {
    const reportText = generatePhysicsQAReportText(scopedAudits);
    triggerFileDownload(
      reportText,
      `CourtRig_Physics_QA_${zipSlug}_${tag}.txt`,
      'text/plain',
    );
    setStatusMessage(
      `Downloaded Physics & Foot-Lock QA Report (.txt) for ${packLabelText}.`,
    );
  };

  const handleDownloadControllerTemplate = () => {
    const controllerName = isAllScope
      ? 'CourtRig_Basketball_Controller'
      : `CourtRig_${selectedCategory.fileSlug}_Controller`;
    const controllerJson = generateUnityAnimatorControllerJSON(
      selectedClips,
      tuning,
      controllerName,
    );
    const filename = `${controllerName}_${tag}.controller.json`;
    triggerFileDownload(controllerJson, filename, 'application/json');
    setStatusMessage(
      `Downloaded ${filename} (pre-wired Animator Controller JSON template for ${packLabelText}).`,
    );
  };

  const handleDownloadPackPy = () => {
    const packScript = generateBlenderPythonScript(selectedClips, tuning);
    const packName = `CourtRig_${zipSlug}_${tag}.py`;
    triggerFileDownload(packScript, packName, 'text/x-python');
    setStatusMessage(`Downloaded Blender Python script for ${packLabelText} (${packName}).`);
  };

  const handleDownloadSinglePy = () => {
    triggerFileDownload(singleClipPy, `${filenameBase}.py`, 'text/x-python');
    setStatusMessage(`Downloaded ${filenameBase}.py for Blender.`);
  };

  const handleDownloadBVH = () => {
    const bvh = generateBVH(activeClip, tuning);
    triggerFileDownload(bvh, `${filenameBase}.bvh`, 'text/plain');
    setStatusMessage(`Downloaded ${filenameBase}.bvh motion capture file.`);
  };

  const handleDownloadGLB = async () => {
    try {
      setGlbLoading(true);
      const buffer = await onExportGLB();
      triggerFileDownload(buffer, `${filenameBase}.glb`, 'model/gltf-binary');
      setStatusMessage(`Exported rigged 3D asset ${filenameBase}.glb.`);
    } catch {
      setStatusMessage('Unable to export GLB right now. Please try again.');
    } finally {
      setGlbLoading(false);
    }
  };

  const handleCopyPython = async () => {
    try {
      await navigator.clipboard.writeText(singleClipPy);
      setCopied(true);
      setStatusMessage('Copied Blender Python script to clipboard.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatusMessage('Clipboard access blocked. Use the Download button instead.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C1424]/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl rounded-2xl border border-amber-200/20 bg-[#162138] text-amber-50 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Hardwood Court-Stripe Top Accent */}
        <div className="h-1 w-full bg-gradient-to-r from-orange-600 via-amber-400 to-orange-500" />

        {/* Header */}
        <div className="flex items-center justify-between border-b border-amber-200/15 bg-[#1B2843]/90 px-6 py-4">
          <div>
            <h2
              id="export-modal-title"
              className="font-display text-2xl font-bold tracking-tight text-amber-50"
            >
              Export Basketball Pack — Unity &amp; Blender
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-300 font-mono-tabular">
              <span className="text-amber-300 font-medium">{packLabelText}</span>
              <span aria-hidden="true">·</span>
              <span>54-Bone Mixamo + Ball</span>
              <span aria-hidden="true">·</span>
              <span>{tuning.rootMotion ? 'Root Motion' : 'In-Place'}</span>
              <span aria-hidden="true">·</span>
              <span>{tuning.exportFps} fps</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 hover:bg-amber-200/10 hover:text-amber-50 transition-colors focus-visible:outline-2 focus-visible:outline-orange-400"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {/* Category Scope Selector */}
          <section aria-label="Choose animation category to export">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-amber-400 shrink-0" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-amber-200">
                  1. Pick Category or Full Pack
                </h3>
              </div>
              <span className="text-xs text-slate-300 font-mono-tabular">
                {selectedClips.length} {selectedClips.length === 1 ? 'clip' : 'clips'} selected
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {CLIP_CATEGORIES.map((cat) => {
                const count = categoryCounts[cat.id];
                const isSelected = selectedCategoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-all ${
                      isSelected
                        ? 'border-orange-400 bg-gradient-to-r from-orange-500/25 to-amber-500/15 text-amber-50 shadow-sm shadow-orange-500/20'
                        : 'border-amber-200/12 bg-[#1D2B47] text-slate-200 hover:border-amber-300/40 hover:bg-[#233456]'
                    }`}
                  >
                    <span className="text-xs font-semibold truncate">{cat.label}</span>
                    <span
                      className={`text-xs font-mono-tabular font-bold shrink-0 ${
                        isSelected ? 'text-amber-300' : 'text-slate-400'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-slate-300">{selectedCategory.description}</p>
          </section>

          {/* Primary Category Downloads */}
          <section className="space-y-2.5" aria-label="Download selected category pack">
            <h3 className="text-xs font-bold uppercase tracking-wider text-amber-200">
              2. Download {packLabelText}
            </h3>

            {/* Hero CTA: Unity 1:1 Pack for Selected Category */}
            <button
              type="button"
              onClick={handleDownloadCategoryUnityPack}
              disabled={unityZipLoading}
              className="w-full flex items-center justify-between gap-4 rounded-xl border border-amber-300/60 bg-gradient-to-r from-orange-500 via-orange-500 to-amber-500 px-5 py-4 text-left text-slate-950 hover:from-orange-400 hover:to-amber-400 transition-all shadow-lg shadow-orange-500/20 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
            >
              <div>
                <div className="flex items-center gap-2 text-base font-bold">
                  <Box className="h-4 w-4 shrink-0" />
                  <span>
                    {unityZipLoading
                      ? `Packaging Unity 1:1 Pack — ${packLabelText}...`
                      : `Unity 1:1 Pack — ${packLabelText} (.zip)`}
                  </span>
                </div>
                <p className="mt-1 text-xs font-medium text-slate-950/85">
                  Includes only <strong>{packLabelText}</strong>: native 60 fps <strong>.anim</strong> builder
                  (zero Blender needed), 54-bone Mixamo Prefab, pre-wired Animator Controller, playable Test
                  Court, zero-compression FBX importer &amp; Physics QA report.
                </p>
              </div>
              <Download className="h-5 w-5 shrink-0" />
            </button>

            {/* Secondary Category Exports */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={handleDownloadCategoryZip}
                disabled={zipLoading}
                className="flex items-center justify-between gap-3 rounded-xl border border-amber-200/18 bg-[#1E2D4A] px-3.5 py-3 text-left text-amber-50 hover:border-orange-400/60 hover:bg-[#25375A] transition-colors disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-orange-400"
              >
                <div className="text-xs min-w-0">
                  <div className="font-semibold text-amber-50 truncate">
                    {zipLoading ? 'Packaging ZIP...' : `Blender & GLB (.zip)`}
                  </div>
                  <div className="text-[11px] text-slate-300 truncate">
                    {selectedClips.length} .py, .bvh &amp; multi-clip .glb
                  </div>
                </div>
                <Archive className="h-4 w-4 text-amber-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={handleDownloadPackPy}
                className="flex items-center justify-between gap-3 rounded-xl border border-amber-200/18 bg-[#1E2D4A] px-3.5 py-3 text-left text-amber-50 hover:border-orange-400/60 hover:bg-[#25375A] transition-colors focus-visible:outline-2 focus-visible:outline-orange-400"
              >
                <div className="text-xs min-w-0">
                  <div className="font-semibold text-amber-50 truncate">
                    Master Blender (.py)
                  </div>
                  <div className="text-[11px] text-slate-300 truncate">
                    All {selectedClips.length} clips on NLA tracks
                  </div>
                </div>
                <Package className="h-4 w-4 text-orange-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={handleDownloadControllerTemplate}
                className="flex items-center justify-between gap-3 rounded-xl border border-amber-200/18 bg-[#1E2D4A] px-3.5 py-3 text-left text-amber-50 hover:border-orange-400/60 hover:bg-[#25375A] transition-colors focus-visible:outline-2 focus-visible:outline-orange-400"
              >
                <div className="text-xs min-w-0">
                  <div className="font-semibold text-amber-50 truncate">
                    Animator (.controller.json)
                  </div>
                  <div className="text-[11px] text-slate-300 truncate">
                    Wired states for {selectedClips.length} clips
                  </div>
                </div>
                <FileCode2 className="h-4 w-4 text-amber-400 shrink-0" />
              </button>
            </div>
          </section>

          {/* Active Single Clip Downloads */}
          <section className="space-y-2.5" aria-label="Download active single clip">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-200">
                Or Export Active Clip Only
              </h3>
              <span className="text-xs text-slate-300 font-mono-tabular truncate">
                {activeClip.shortTitle} · {totalFrames}f @ {tuning.exportFps}fps
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={handleDownloadUnitySinglePack}
                disabled={unitySingleLoading}
                className="flex items-center justify-between gap-2 rounded-xl border border-orange-400/40 bg-orange-500/15 px-3 py-2.5 text-left text-amber-50 hover:border-orange-400/80 hover:bg-orange-500/25 transition-colors disabled:opacity-70"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-amber-200 truncate">
                    {unitySingleLoading ? 'Packing...' : 'Unity 1:1'}
                  </div>
                  <div className="text-[10px] text-slate-300 font-mono-tabular">.zip</div>
                </div>
                <Box className="h-3.5 w-3.5 text-orange-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={handleDownloadSinglePy}
                className="flex items-center justify-between gap-2 rounded-xl border border-amber-200/15 bg-[#1B2843] px-3 py-2.5 text-left text-amber-50 hover:border-amber-300/45 hover:bg-[#223254] transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">Blender</div>
                  <div className="text-[10px] text-slate-300 font-mono-tabular">.py</div>
                </div>
                <FileCode2 className="h-3.5 w-3.5 text-amber-300 shrink-0" />
              </button>

              <button
                type="button"
                onClick={handleDownloadBVH}
                className="flex items-center justify-between gap-2 rounded-xl border border-amber-200/15 bg-[#1B2843] px-3 py-2.5 text-left text-amber-50 hover:border-amber-300/45 hover:bg-[#223254] transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">Mocap</div>
                  <div className="text-[10px] text-slate-300 font-mono-tabular">.bvh</div>
                </div>
                <Download className="h-3.5 w-3.5 text-amber-300 shrink-0" />
              </button>

              <button
                type="button"
                onClick={handleDownloadGLB}
                disabled={glbLoading}
                className="flex items-center justify-between gap-2 rounded-xl border border-amber-200/15 bg-[#1B2843] px-3 py-2.5 text-left text-amber-50 hover:border-amber-300/45 hover:bg-[#223254] transition-colors disabled:opacity-60"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">
                    {glbLoading ? 'Baking...' : '3D Asset'}
                  </div>
                  <div className="text-[10px] text-slate-300 font-mono-tabular">.glb</div>
                </div>
                <FileOutput className="h-3.5 w-3.5 text-amber-300 shrink-0" />
              </button>
            </div>
          </section>

          {/* Physics & Foot-Lock QA Self-Check Accordion */}
          <div className="rounded-xl border border-amber-200/15 bg-[#121C30]">
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <button
                type="button"
                onClick={() => setShowAuditReport((v) => !v)}
                className="flex items-center gap-2 text-left text-xs font-semibold text-amber-50 hover:text-amber-300 transition-colors"
              >
                <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>
                  Physics &amp; Foot-Lock QA — {selectedCategory.label} ({passedCount}/{scopedAudits.length} Passed)
                </span>
                {showAuditReport ? (
                  <ChevronUp className="h-3.5 w-3.5 text-slate-300" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-300" />
                )}
              </button>
              <button
                type="button"
                onClick={handleDownloadQAReport}
                className="text-xs font-semibold text-amber-300 hover:text-amber-200 transition-colors whitespace-nowrap"
              >
                Download QA .txt
              </button>
            </div>

            {showAuditReport && (
              <div className="border-t border-amber-200/10 max-h-56 overflow-auto">
                <table className="w-full text-left text-[11px] font-mono-tabular">
                  <thead className="sticky top-0 bg-[#192540] text-amber-200/80 border-b border-amber-200/10">
                    <tr>
                      <th className="px-3 py-2 font-medium">Clip</th>
                      <th className="px-2 py-2 font-medium text-right">Max Slide</th>
                      <th className="px-2 py-2 font-medium text-right">Min Y</th>
                      <th className="px-2 py-2 font-medium text-right">Jump Rise / Hang</th>
                      <th className="px-2 py-2 font-medium text-right">Max Δv Hip</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-200/8 text-slate-200">
                    {scopedAudits.map((a) => (
                      <tr key={a.clipId} className="hover:bg-amber-200/[0.04]">
                        <td className="px-3 py-1.5 text-amber-50 whitespace-nowrap">
                          {a.clipId}
                        </td>
                        <td className="px-2 py-1.5 text-right text-emerald-400 whitespace-nowrap">
                          {a.maxPlantedFootSlideCm.toFixed(3)} cm
                        </td>
                        <td className="px-2 py-1.5 text-right text-emerald-400 whitespace-nowrap">
                          {a.lowestFootHeightCm.toFixed(3)} cm
                        </td>
                        <td className="px-2 py-1.5 text-right whitespace-nowrap">
                          {a.hasJump
                            ? `${a.jumpRiseM.toFixed(2)}m / ${a.measuredHangTimeSec.toFixed(3)}s`
                            : 'Grounded'}
                        </td>
                        <td className="px-2 py-1.5 text-right text-amber-100 whitespace-nowrap">
                          {a.maxHipSpeedDeltaMps.toFixed(2)} m/s
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 10-Second Unity 1:1 Setup Guide */}
          <div className="rounded-xl border border-amber-200/12 bg-[#121C30] p-4">
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-xs font-semibold text-amber-100">
                10-Second Unity 1:1 Setup (Zero Blender Required)
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowScriptPreview((v) => !v)}
                  className="text-xs font-medium text-slate-300 hover:text-amber-50 transition-colors whitespace-nowrap"
                >
                  {showScriptPreview ? 'Hide Script Preview' : 'Inspect Python Script'}
                </button>
                <span className="text-slate-500" aria-hidden="true">
                  ·
                </span>
                <button
                  type="button"
                  onClick={handleCopyPython}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 hover:text-amber-200 transition-colors whitespace-nowrap"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy Script'}
                </button>
              </div>
            </div>
            <ol className="mt-2.5 space-y-1.5 text-xs text-slate-300 list-decimal list-inside">
              <li>
                Copy <code className="font-mono-tabular text-amber-200">Assets/CourtRig/</code> from the downloaded
                ZIP straight into your Unity project&apos;s{' '}
                <code className="font-mono-tabular text-amber-200">Assets/</code> folder.
              </li>
              <li>
                Click{' '}
                <code className="font-mono-tabular text-orange-300">
                  Tools → CourtRig → 1. Build 1:1 Rig, All Clips &amp; Animator
                </code>{' '}
                to generate the 54-bone Prefab, native 60 fps{' '}
                <code className="font-mono-tabular text-amber-200">.anim</code> clips, and Animator Controller.
              </li>
              <li>
                Click{' '}
                <code className="font-mono-tabular text-orange-300">
                  Tools → CourtRig → 2. Spawn 1:1 Test Court &amp; Player
                </code>{' '}
                and press <span className="text-amber-100 font-medium">Play</span>.
              </li>
            </ol>

            {showScriptPreview && (
              <pre className="mt-3 max-h-44 overflow-auto rounded-lg border border-amber-200/12 bg-[#0D1524] p-3 text-[11px] leading-relaxed text-slate-200 font-mono-tabular select-text">
                {singleClipPy.slice(0, 3200)}
                {singleClipPy.length > 3200
                  ? '\n# ... (truncated in preview; download or copy for full keyframe data)'
                  : ''}
              </pre>
            )}
          </div>

          {statusMessage && (
            <div className="flex items-center justify-between rounded-xl border border-amber-400/40 bg-orange-500/15 px-4 py-2.5 text-xs text-amber-100">
              <span>{statusMessage}</span>
              <button
                type="button"
                onClick={() => setStatusMessage(null)}
                className="text-amber-300 hover:text-white font-semibold ml-3 shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
