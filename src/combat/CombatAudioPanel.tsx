import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Loader2,
  Music,
  RefreshCw,
  Sparkles,
  Swords,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { CombatClipSpec } from './combatRigSpec';
import { combatAudioEngine, CombatSfxConfig } from './combatAudioEngine';

export type LyriaModelMode = 'clip' | 'pro';

export interface GeneratedAudioTrack {
  id: string;
  title: string;
  prompt: string;
  model: string;
  mode: LyriaModelMode;
  durationHint: string;
  audioDataUrl: string;
  mimeType: string;
  lyrics: string;
  createdAt: string;
}

interface CombatAudioPanelProps {
  activeClip: CombatClipSpec;
  isSwordEquipped: boolean;
  isViewportPlaying: boolean;
  sfxConfig: CombatSfxConfig;
  onSfxConfigChange: (next: CombatSfxConfig) => void;
  onToast: (msg: string) => void;
}

function buildActiveMovePrompt(clip: CombatClipSpec, isSword: boolean): string {
  const isHeavy =
    clip.unityRole === 'finisher' ||
    clip.unityRole === 'smash' ||
    clip.unityRole === 'launcher' ||
    clip.unityRole === 'airSmash';

  if (clip.category === 'soulreaper' || isSword) {
    return `High-intensity Bleach anime swordfight battle theme for "${clip.title}", Spanish acoustic flamenco guitar riff layered over dramatic orchestral strings, razor-sharp metallic katana clash percussive accents, booming taiko drums, ${isHeavy ? 'massive cinematic bass impact drops and Getsuga energy swells' : 'fast 146 BPM rhythmic sword-duel groove'}, instrumental, clean studio mix.`;
  }
  if (clip.category === 'shinobi') {
    return `Energetic Naruto shinobi taijutsu combat cue for "${clip.title}", fast shamisen arpeggios, shakuhachi flute stabs, thunderous Japanese taiko war drums, crisp martial hand-to-hand percussive hits and agile kunai metallic accents, ${isHeavy ? 'explosive climax impact hits' : 'driving 150 BPM combo rhythm'}, instrumental.`;
  }
  return `Explosive Shonen Dragon Ball Budokai arena battle music for "${clip.title}", driving 154 BPM overdriven electric guitar shred, punchy orchestral brass stabs, rapid martial-arts tom fills, ${isHeavy ? 'heavy sub-bass impact shockwaves and finisher power chords' : 'relentless combo rush energy'}, instrumental, game-ready mix.`;
}

const LYRIA_PRESETS: Array<{ id: string; label: string; prompt: string }> = [
  {
    id: 'bleach_bankai',
    label: 'Bleach Bankai Clash',
    prompt:
      'Dramatic anime Soul Reaper katana duel soundtrack, aggressive Spanish flamenco guitar, soaring dark strings, sharp metallic steel blade clash hits, thunderous taiko percussion, intense 144 BPM instrumental battle music.',
  },
  {
    id: 'dbz_budokai',
    label: 'DBZ Budokai Rush',
    prompt:
      'High-octane Shonen martial arts fighting game track, 156 BPM distorted lead guitar riff, brass hit accents, punchy double-kick drums, explosive combo impact risers, heroic anime tournament arena instrumental.',
  },
  {
    id: 'naruto_taijutsu',
    label: 'Naruto Taijutsu',
    prompt:
      'Fast-paced shinobi hand-to-hand combat music, driving Japanese shamisen, fierce taiko war drums, piercing shakuhachi flute phrases, agile percussive clacks and heavy impact drops, 148 BPM instrumental.',
  },
  {
    id: 'impact_stinger',
    label: 'Boss Finisher SFX Stem',
    prompt:
      'Cinematic anime heavy attack and finisher percussion stem, huge sub-bass impact hits, sharp metallic sword slash accents, dramatic rising tension sweeps, booming war drums, tight studio sound design, instrumental.',
  },
];

export const CombatAudioPanel: React.FC<CombatAudioPanelProps> = ({
  activeClip,
  isSwordEquipped,
  isViewportPlaying,
  sfxConfig,
  onSfxConfigChange,
  onToast,
}) => {
  const [mode, setMode] = useState<LyriaModelMode>('clip');
  const [prompt, setPrompt] = useState<string>(() =>
    buildActiveMovePrompt(activeClip, isSwordEquipped),
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [tracks, setTracks] = useState<GeneratedAudioTrack[]>([]);
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);
  const [syncWithViewport, setSyncWithViewport] = useState(true);
  const [loopTrack, setLoopTrack] = useState(true);
  const [showLyrics, setShowLyrics] = useState(false);

  const audioElRef = useRef<HTMLAudioElement | null>(null);

  const activeTrack = tracks.find((t) => t.id === selectedTrackId) ?? tracks[0] ?? null;

  // Sync generated Lyria audio playback with 3D viewport play/pause when enabled
  useEffect(() => {
    const el = audioElRef.current;
    if (!el || !activeTrack || !syncWithViewport) return;
    if (isViewportPlaying) {
      void el.play().catch(() => {
        // Browser may require direct click on audio element if not unlocked
      });
    } else {
      el.pause();
    }
  }, [isViewportPlaying, syncWithViewport, activeTrack]);

  const handleGenerate = async () => {
    const trimmed = prompt.trim();
    if (trimmed.length < 3 || isGenerating) return;

    combatAudioEngine.unlock();
    setIsGenerating(true);
    setErrorMsg(null);

    try {
      const resp = await fetch('/api/audio/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: trimmed, mode }),
      });

      const payload = (await resp.json().catch(() => ({}))) as {
        audioDataUrl?: string;
        mimeType?: string;
        lyrics?: string;
        model?: string;
        durationHint?: string;
        error?: string;
      };

      if (!resp.ok || !payload.audioDataUrl) {
        setErrorMsg(payload.error || `Audio generation failed (HTTP ${resp.status}).`);
        return;
      }

      const nextTrack: GeneratedAudioTrack = {
        id: `lyria-${Date.now()}`,
        title: `${activeClip.shortTitle} · ${mode === 'pro' ? 'Pro Track' : '30s Clip'}`,
        prompt: trimmed,
        model: payload.model ?? (mode === 'pro' ? 'lyria-3-pro-preview' : 'lyria-3-clip-preview'),
        mode,
        durationHint: payload.durationHint ?? (mode === 'pro' ? 'Full Track' : '~30s Clip'),
        audioDataUrl: payload.audioDataUrl,
        mimeType: payload.mimeType ?? 'audio/mpeg',
        lyrics: payload.lyrics ?? '',
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setTracks((prev) => [nextTrack, ...prev]);
      setSelectedTrackId(nextTrack.id);
      onToast(`Generated ${nextTrack.durationHint} with ${nextTrack.model}!`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to reach /api/audio/generate. Check the development server.',
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownloadTrack = (track: GeneratedAudioTrack) => {
    const a = document.createElement('a');
    a.href = track.audioDataUrl;
    const ext = track.mimeType.includes('wav') ? 'wav' : 'mp3';
    const slug = track.title.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
    a.download = `CourtRig_Lyria3_${slug}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onToast(`Downloaded ${a.download}`);
  };

  const updateSfx = (patch: Partial<CombatSfxConfig>) => {
    combatAudioEngine.unlock();
    onSfxConfigChange({ ...sfxConfig, ...patch });
  };

  const triggerTestPad = (kind: 'light' | 'heavy' | 'slash' | 'getsuga') => {
    combatAudioEngine.unlock();
    if (!sfxConfig.enabled) {
      const enabledCfg = { ...sfxConfig, enabled: true };
      combatAudioEngine.setConfig(enabledCfg);
      onSfxConfigChange(enabledCfg);
    }
    if (kind === 'light') {
      combatAudioEngine.playWhoosh(0.95, false);
      setTimeout(() => combatAudioEngine.playImpact('rush', 'RH', 11.5, false), 55);
    } else if (kind === 'heavy') {
      combatAudioEngine.playWhoosh(1.2, true);
      setTimeout(() => combatAudioEngine.playImpact('finisher', 'RF', 16.5, false), 70);
    } else if (kind === 'slash') {
      combatAudioEngine.playKatanaSlash(1.1, false, false);
      setTimeout(() => combatAudioEngine.playImpact('rush', 'RH', 13.0, true), 65);
    } else {
      combatAudioEngine.playSwordDraw();
      setTimeout(() => combatAudioEngine.playKatanaSlash(1.35, true, true), 90);
      setTimeout(() => combatAudioEngine.playImpact('finisher', 'RH', 17.5, true), 155);
    }
  };

  return (
    <div className="grid max-h-[245px] grid-cols-1 gap-3.5 overflow-y-auto pr-1 lg:grid-cols-12">
      {/* Left Column: Real-Time Frame-Synced Combat SFX Synthesizer */}
      <div className="rounded-xl border border-[#25283B] bg-[#151624] p-3.5 lg:col-span-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Volume2 className="h-4 w-4 text-cyan-400" />
            <span className="text-sm font-bold text-white">Live Combat Sound Effects</span>
          </div>
          <button
            type="button"
            onClick={() => updateSfx({ enabled: !sfxConfig.enabled })}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-bold transition-colors ${
              sfxConfig.enabled
                ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                : 'border-[#2E324B] bg-[#1C1E30] text-slate-400 hover:text-white'
            }`}
          >
            {sfxConfig.enabled ? (
              <>
                <Volume2 className="h-3.5 w-3.5" /> On
              </>
            ) : (
              <>
                <VolumeX className="h-3.5 w-3.5" /> Muted
              </>
            )}
          </button>
        </div>

        {/* Master Volume Slider */}
        <div className="mt-3 flex items-center gap-3">
          <span className="text-xs font-semibold text-slate-300">Volume</span>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(sfxConfig.masterVolume * 100)}
            onChange={(e) => updateSfx({ masterVolume: Number(e.target.value) / 100 })}
            className="h-1.5 flex-1 cursor-pointer accent-rose-500"
            aria-label="Combat SFX Master Volume"
          />
          <span className="w-10 text-right font-mono text-xs font-bold text-amber-300 tabular-nums">
            {Math.round(sfxConfig.masterVolume * 100)}%
          </span>
        </div>

        {/* Per-Layer SFX Switches */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {(
            [
              { key: 'impacts', label: 'Hits' },
              { key: 'slashes', label: 'Sword Slashes' },
              { key: 'whooshes', label: 'Whooshes' },
              { key: 'footsteps', label: 'Footsteps' },
              { key: 'aura', label: 'Aura Finish' },
            ] as const
          ).map((layer) => {
            const on = sfxConfig[layer.key];
            return (
              <button
                key={layer.key}
                type="button"
                onClick={() => updateSfx({ [layer.key]: !on })}
                className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors ${
                  on
                    ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200'
                    : 'border-[#2C2F46] bg-[#1B1D2E] text-slate-400 hover:text-white'
                }`}
              >
                {layer.label}: {on ? 'ON' : 'OFF'}
              </button>
            );
          })}
        </div>

        {/* Instant Soundboard Audition Pads */}
        <div className="mt-3 border-t border-[#24273B] pt-2.5">
          <div className="mb-2 text-xs font-semibold text-slate-400">Test Sound Effects</div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => triggerTestPad('light')}
              className="rounded-lg border border-[#2E324B] bg-[#1C1E30] px-2 py-1.5 text-xs font-bold text-slate-100 hover:border-amber-400 hover:text-amber-200"
            >
              Light Hit
            </button>
            <button
              type="button"
              onClick={() => triggerTestPad('heavy')}
              className="rounded-lg border border-rose-500/50 bg-rose-950/45 px-2 py-1.5 text-xs font-bold text-rose-200 hover:border-rose-400"
            >
              Heavy Hit
            </button>
            <button
              type="button"
              onClick={() => triggerTestPad('slash')}
              className="rounded-lg border border-cyan-500/50 bg-cyan-950/45 px-2 py-1.5 text-xs font-bold text-cyan-200 hover:border-cyan-400"
            >
              Slash
            </button>
            <button
              type="button"
              onClick={() => triggerTestPad('getsuga')}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-amber-400/60 bg-amber-500/15 px-2 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
            >
              <Zap className="h-3.5 w-3.5" /> Finisher
            </button>
          </div>
        </div>
      </div>

      {/* Right Column: Lyria 3 AI Soundtrack & Combat Audio Generator */}
      <div className="rounded-xl border border-[#25283B] bg-[#151624] p-3.5 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Music className="h-4 w-4 text-rose-400" />
            <span className="text-sm font-bold text-white">Battle Music Generator</span>
          </div>

          <div className="flex items-center rounded-lg border border-[#2E324B] bg-[#10111C] p-0.5">
            <button
              type="button"
              onClick={() => setMode('clip')}
              className={`rounded-md px-2.5 py-1 text-xs font-bold transition-colors ${
                mode === 'clip'
                  ? 'bg-rose-500 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
              title="Fast 30-second battle music clip"
            >
              30s Clip
            </button>
            <button
              type="button"
              onClick={() => setMode('pro')}
              className={`rounded-md px-2.5 py-1 text-xs font-bold transition-colors ${
                mode === 'pro'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
              title="Full-length battle soundtrack"
            >
              Full Track
            </button>
          </div>
        </div>

        {/* Quick Style Presets */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPrompt(buildActiveMovePrompt(activeClip, isSwordEquipped))}
            className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/50 bg-cyan-500/15 px-2.5 py-1 text-xs font-bold text-cyan-200 hover:bg-cyan-500/25"
          >
            <Swords className="h-3.5 w-3.5" />
            Match Current Move
          </button>
          {LYRIA_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setPrompt(preset.prompt)}
              className="rounded-lg border border-[#2C2F46] bg-[#1B1D2E] px-2.5 py-1 text-xs font-semibold text-slate-200 hover:border-rose-400/60 hover:text-white"
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Prompt Input + Generate CTA */}
        <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe your battle music style, instruments, or tempo..."
            className="flex-1 resize-none rounded-lg border border-[#2E324B] bg-[#0F101A] px-3 py-2 text-xs text-white placeholder:text-slate-400 focus:border-cyan-400 focus:outline-none"
          />
          <button
            type="button"
            disabled={isGenerating || prompt.trim().length < 3}
            onClick={handleGenerate}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-rose-500 px-4 py-2 text-xs font-bold text-white shadow-md shadow-rose-500/20 hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Generating...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Generate Music
              </>
            )}
          </button>
        </div>

        {/* Honest Error Feedback */}
        {errorMsg && (
          <div className="mt-2 flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-950/40 px-2.5 py-2 text-[11px] text-rose-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Active Generated Track Player */}
        {activeTrack && (
          <div className="mt-2.5 rounded-lg border border-amber-400/25 bg-slate-950/70 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="truncate text-xs font-bold text-amber-100">
                  {activeTrack.title}
                </span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                  {activeTrack.model}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSyncWithViewport((v) => !v)}
                  className={`rounded border px-2 py-0.5 text-[10px] font-bold ${
                    syncWithViewport
                      ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  3D Sync: {syncWithViewport ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => setLoopTrack((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-bold ${
                    loopTrack
                      ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                      : 'border-slate-700 bg-slate-900 text-slate-400'
                  }`}
                >
                  <RefreshCw className="h-2.5 w-2.5" /> Loop
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadTrack(activeTrack)}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-slate-200 hover:border-amber-400/60"
                >
                  <Download className="h-2.5 w-2.5" /> MP3
                </button>
              </div>
            </div>

            <audio
              ref={audioElRef}
              key={activeTrack.id}
              src={activeTrack.audioDataUrl}
              controls
              loop={loopTrack}
              className="mt-2 h-8 w-full"
            />

            {activeTrack.lyrics && (
              <div className="mt-1.5">
                <button
                  type="button"
                  onClick={() => setShowLyrics((s) => !s)}
                  className="text-[10px] font-semibold text-slate-400 hover:text-amber-300"
                >
                  {showLyrics ? 'Hide Lyria Structure Notes' : 'Show Lyria Structure Notes'}
                </button>
                {showLyrics && (
                  <pre className="mt-1 max-h-20 overflow-y-auto whitespace-pre-wrap rounded bg-slate-900/90 p-2 font-mono text-[10px] text-slate-300">
                    {activeTrack.lyrics}
                  </pre>
                )}
              </div>
            )}

            {tracks.length > 1 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {tracks.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTrackId(t.id)}
                    className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                      t.id === activeTrack.id
                        ? 'bg-orange-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:text-white'
                    }`}
                  >
                    {t.title} ({t.createdAt})
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
