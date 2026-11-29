import { CombatClipSpec, LimbCode } from './combatRigSpec';

export interface CombatSfxConfig {
  enabled: boolean;
  masterVolume: number; // 0..1
  impacts: boolean;
  slashes: boolean;
  whooshes: boolean;
  footsteps: boolean;
  aura: boolean;
}

export const DEFAULT_COMBAT_SFX_CONFIG: CombatSfxConfig = {
  enabled: true,
  masterVolume: 0.78,
  impacts: true,
  slashes: true,
  whooshes: true,
  footsteps: true,
  aura: true,
};

/**
 * Zero-latency Web Audio procedural Combat SFX Engine for Shonen Martial Arts & Zanpakuto Swordplay.
 * Synthesizes crisp punch/kick impacts, anime air whooshes, metallic katana draws/slashes,
 * Getsuga energy bursts, tatami footsteps, and Chiburi spiritual-pressure chimes synced to 60 FPS frames.
 */
class CombatAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private whiteNoiseBuf: AudioBuffer | null = null;
  private pinkNoiseBuf: AudioBuffer | null = null;
  private config: CombatSfxConfig = { ...DEFAULT_COMBAT_SFX_CONFIG };

  public setConfig(next: CombatSfxConfig): void {
    this.config = { ...next };
    if (this.masterGain && this.ctx) {
      const target = next.enabled ? Math.max(0, Math.min(1, next.masterVolume)) : 0;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
    }
  }

  public getConfig(): CombatSfxConfig {
    return this.config;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.value = this.config.enabled ? this.config.masterVolume : 0;

      // Soft broadcast dynamics limiter prevents clipping during rapid multi-hit combos
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 12;
      limiter.ratio.value = 6;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.08;

      master.connect(limiter);
      limiter.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = master;
      this.buildNoiseBuffers(ctx);
    }
    return this.ctx;
  }

  private buildNoiseBuffers(ctx: AudioContext): void {
    const length = Math.floor(ctx.sampleRate * 1.2);
    const white = ctx.createBuffer(1, length, ctx.sampleRate);
    const wData = white.getChannelData(0);
    for (let i = 0; i < length; i++) {
      wData[i] = Math.random() * 2 - 1;
    }

    const pink = ctx.createBuffer(1, length, ctx.sampleRate);
    const pData = pink.getChannelData(0);
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0;
    for (let i = 0; i < length; i++) {
      const wn = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + wn * 0.0555179;
      b1 = 0.99332 * b1 + wn * 0.0750759;
      b2 = 0.96900 * b2 + wn * 0.1538520;
      b3 = 0.86650 * b3 + wn * 0.3104856;
      b4 = 0.55000 * b4 + wn * 0.5329522;
      b5 = -0.7616 * b5 - wn * 0.0168980;
      pData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + wn * 0.5362) * 0.11;
      b6 = wn * 0.115926;
    }

    this.whiteNoiseBuf = white;
    this.pinkNoiseBuf = pink;
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  }

  private ready(): { ctx: AudioContext; out: GainNode; now: number } | null {
    if (!this.config.enabled) return null;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return null;
    if (ctx.state === 'suspended') {
      // Browser autoplay policy requires a user gesture before sounding
      return null;
    }
    return { ctx, out: this.masterGain, now: ctx.currentTime };
  }

  /** Fast martial-arts limb air whip / whoosh */
  public playWhoosh(intensity = 1.0, isHeavy = false): void {
    if (!this.config.whooshes) return;
    const r = this.ready();
    if (!r || !this.pinkNoiseBuf) return;
    const { ctx, out, now } = r;

    const dur = isHeavy ? 0.24 : 0.14;
    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = isHeavy ? 1.8 : 2.6;
    const startHz = isHeavy ? 260 : 420;
    const peakHz = isHeavy ? 1150 : 1650;
    filter.frequency.setValueAtTime(startHz, now);
    filter.frequency.exponentialRampToValueAtTime(peakHz, now + dur * 0.38);
    filter.frequency.exponentialRampToValueAtTime(190, now + dur);

    const gain = ctx.createGain();
    const vol = Math.min(0.65, (isHeavy ? 0.42 : 0.28) * intensity);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + dur * 0.28);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(now, Math.random() * 0.3, dur + 0.02);
  }

  /** Metallic Iaido Zanpakuto draw ("shing!") */
  public playSwordDraw(): void {
    if (!this.config.slashes) return;
    const r = this.ready();
    if (!r || !this.whiteNoiseBuf) return;
    const { ctx, out, now } = r;

    const partials = [1680, 2740, 4190];
    partials.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq * 0.88, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.12, now + 0.08);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.98, now + 0.32);

      const g = ctx.createGain();
      const peak = idx === 0 ? 0.14 : idx === 1 ? 0.10 : 0.06;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(peak, now + 0.022);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.36);
    });

    // Subtle saya scabbard scrape
    const scrape = ctx.createBufferSource();
    scrape.buffer = this.whiteNoiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(3400, now);
    hp.Q.value = 4.2;
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, now);
    sg.gain.linearRampToValueAtTime(0.11, now + 0.03);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    scrape.connect(hp);
    hp.connect(sg);
    sg.connect(out);
    scrape.start(now, 0, 0.18);
  }

  /** Razor Katana swing arc & optional Bleach Getsuga Tenshou energy slash */
  public playKatanaSlash(intensity = 1.0, isHeavy = false, isGetsuga = false): void {
    if (!this.config.slashes) return;
    const r = this.ready();
    if (!r || !this.whiteNoiseBuf || !this.pinkNoiseBuf) return;
    const { ctx, out, now } = r;

    const dur = isGetsuga ? 0.38 : isHeavy ? 0.28 : 0.19;

    // 1. High-velocity steel blade air slice
    const air = ctx.createBufferSource();
    air.buffer = this.whiteNoiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2.4;
    bp.frequency.setValueAtTime(1900, now);
    bp.frequency.exponentialRampToValueAtTime(isHeavy ? 5600 : 4600, now + dur * 0.25);
    bp.frequency.exponentialRampToValueAtTime(950, now + dur);

    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(0.0001, now);
    airGain.gain.linearRampToValueAtTime(Math.min(0.45, 0.28 * intensity), now + 0.025);
    airGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    air.connect(bp);
    bp.connect(airGain);
    airGain.connect(out);
    air.start(now, Math.random() * 0.3, dur + 0.02);

    // 2. Singing katana steel resonance
    const baseHz = isHeavy ? 1480 : 1920;
    [1.0, 1.62, 2.48].forEach((mult, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'sawtooth' : 'sine';
      const f0 = baseHz * mult;
      osc.frequency.setValueAtTime(f0 * 1.15, now);
      osc.frequency.exponentialRampToValueAtTime(f0 * 0.84, now + dur);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 5200;

      const og = ctx.createGain();
      const peak = (idx === 0 ? 0.075 : idx === 1 ? 0.065 : 0.04) * intensity;
      og.gain.setValueAtTime(0.0001, now);
      og.gain.linearRampToValueAtTime(peak, now + 0.015);
      og.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.92);

      osc.connect(lp);
      lp.connect(og);
      og.connect(out);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    });

    // 3. Getsuga Tenshou / Heavy Reiatsu wave roar
    if (isGetsuga || isHeavy) {
      const waveOsc = ctx.createOscillator();
      waveOsc.type = 'sawtooth';
      waveOsc.frequency.setValueAtTime(isGetsuga ? 175 : 140, now);
      waveOsc.frequency.exponentialRampToValueAtTime(44, now + dur);

      const waveFilter = ctx.createBiquadFilter();
      waveFilter.type = 'lowpass';
      waveFilter.frequency.setValueAtTime(isGetsuga ? 1400 : 820, now);
      waveFilter.frequency.exponentialRampToValueAtTime(160, now + dur);

      const waveGain = ctx.createGain();
      waveGain.gain.setValueAtTime(0.0001, now);
      waveGain.gain.linearRampToValueAtTime(isGetsuga ? 0.28 : 0.16, now + 0.03);
      waveGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      waveOsc.connect(waveFilter);
      waveFilter.connect(waveGain);
      waveGain.connect(out);
      waveOsc.start(now);
      waveOsc.stop(now + dur + 0.02);
    }
  }

  /** Punchy Shonen combat hit impact (unarmed martial snap or katana steel cleave) */
  public playImpact(
    role: CombatClipSpec['unityRole'],
    limb: LimbCode,
    velocityMps: number,
    isKatana: boolean,
  ): void {
    if (!this.config.impacts) return;
    const r = this.ready();
    if (!r || !this.whiteNoiseBuf || !this.pinkNoiseBuf) return;
    const { ctx, out, now } = r;

    const isHeavy =
      role === 'finisher' ||
      role === 'smash' ||
      role === 'launcher' ||
      role === 'airSmash' ||
      role === 'dashAttack';
    const isFinisher = role === 'finisher' || role === 'airSmash';
    const isKick = limb === 'RF' || limb === 'LF' || limb === 'RK' || limb === 'LK';
    const speedFactor = Math.max(0.75, Math.min(1.45, velocityMps / 11));

    // 1. Sub-bass anime shockwave punch
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    const startFreq = isFinisher ? 185 : isHeavy ? 160 : isKick ? 145 : 132;
    const endFreq = isFinisher ? 28 : isHeavy ? 34 : 42;
    const subDur = isFinisher ? 0.34 : isHeavy ? 0.24 : 0.15;
    subOsc.frequency.setValueAtTime(startFreq, now);
    subOsc.frequency.exponentialRampToValueAtTime(endFreq, now + subDur);

    const subGain = ctx.createGain();
    const subVol = Math.min(0.85, (isFinisher ? 0.72 : isHeavy ? 0.56 : 0.42) * speedFactor);
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(subVol, now + 0.004);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + subDur);

    subOsc.connect(subGain);
    subGain.connect(out);
    subOsc.start(now);
    subOsc.stop(now + subDur + 0.02);

    // 2. Midrange crack / martial impact slap
    const crack = ctx.createBufferSource();
    crack.buffer = this.whiteNoiseBuf;
    const crackFilter = ctx.createBiquadFilter();
    crackFilter.type = 'bandpass';
    crackFilter.frequency.setValueAtTime(isKatana ? 2600 : isHeavy ? 1180 : 1450, now);
    crackFilter.Q.value = isKatana ? 1.8 : 1.1;

    const crackDur = isFinisher ? 0.18 : isHeavy ? 0.13 : 0.08;
    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(0.0001, now);
    crackGain.gain.linearRampToValueAtTime(
      Math.min(0.65, (isHeavy ? 0.52 : 0.36) * speedFactor),
      now + 0.003,
    );
    crackGain.gain.exponentialRampToValueAtTime(0.0001, now + crackDur);

    crack.connect(crackFilter);
    crackFilter.connect(crackGain);
    crackGain.connect(out);
    crack.start(now, Math.random() * 0.2, crackDur + 0.02);

    // 3. Metallic steel impact clang (if Katana) OR DBZ shockwave harmonic boom (if Finisher/Smash)
    if (isKatana) {
      const clangFreqs = isHeavy ? [1120, 2140, 3620] : [1480, 2680, 4120];
      clangFreqs.forEach((hz, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(hz, now);
        osc.frequency.exponentialRampToValueAtTime(hz * 0.92, now + 0.22);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime((idx === 0 ? 0.18 : 0.10) * speedFactor, now + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, now + (isHeavy ? 0.28 : 0.17));

        osc.connect(g);
        g.connect(out);
        osc.start(now);
        osc.stop(now + 0.30);
      });
    } else if (isHeavy) {
      const punchSnap = ctx.createOscillator();
      punchSnap.type = 'triangle';
      punchSnap.frequency.setValueAtTime(isFinisher ? 520 : 380, now);
      punchSnap.frequency.exponentialRampToValueAtTime(68, now + 0.11);

      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.0001, now);
      pg.gain.linearRampToValueAtTime(0.32 * speedFactor, now + 0.004);
      pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

      punchSnap.connect(pg);
      pg.connect(out);
      punchSnap.start(now);
      punchSnap.stop(now + 0.14);
    }
  }

  /** Dojo stone/tatami foot plant or aerial landing thud */
  public playFootstep(isLanding = false): void {
    if (!this.config.footsteps) return;
    const r = this.ready();
    if (!r || !this.pinkNoiseBuf) return;
    const { ctx, out, now } = r;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isLanding ? 115 : 92, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + (isLanding ? 0.14 : 0.08));

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(isLanding ? 0.36 : 0.18, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, now + (isLanding ? 0.16 : 0.09));

    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  /** Spiritual-pressure aura swell + optional Chiburi blade flick glint */
  public playAuraChiburi(isKatana = true): void {
    if (!this.config.aura) return;
    const r = this.ready();
    if (!r) return;
    const { ctx, out, now } = r;

    // Resonant aura chord
    [110, 165, 220].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.04, now + 0.42);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(idx === 0 ? 0.12 : 0.06, now + 0.09);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);

      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.5);
    });

    if (isKatana) {
      const glint = ctx.createOscillator();
      glint.type = 'sine';
      glint.frequency.setValueAtTime(3480, now + 0.04);
      glint.frequency.exponentialRampToValueAtTime(4920, now + 0.12);
      const gg = ctx.createGain();
      gg.gain.setValueAtTime(0.0001, now + 0.04);
      gg.gain.linearRampToValueAtTime(0.09, now + 0.055);
      gg.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      glint.connect(gg);
      gg.connect(out);
      glint.start(now + 0.04);
      glint.stop(now + 0.30);
    }
  }

  /** DBZ Instant Transmission / Bleach Shunpo high-velocity teleport vanish sound */
  public playTeleportShunpo(isSkyWarp = false): void {
    if (!this.config.aura && !this.config.whooshes) return;
    const r = this.ready();
    if (!r || !this.whiteNoiseBuf) return;
    const { ctx, out, now } = r;

    // 1. Classic high-frequency warp chirp ("ZWOOP!")
    const chirp = ctx.createOscillator();
    chirp.type = 'sine';
    chirp.frequency.setValueAtTime(isSkyWarp ? 1680 : 1320, now);
    chirp.frequency.exponentialRampToValueAtTime(isSkyWarp ? 420 : 310, now + 0.055);
    chirp.frequency.exponentialRampToValueAtTime(isSkyWarp ? 2400 : 1960, now + 0.13);

    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.0001, now);
    cg.gain.linearRampToValueAtTime(0.24, now + 0.012);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    chirp.connect(cg);
    cg.connect(out);
    chirp.start(now);
    chirp.stop(now + 0.18);

    // 2. Vacuum air-snap burst
    const air = ctx.createBufferSource();
    air.buffer = this.whiteNoiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3.2;
    bp.frequency.setValueAtTime(3400, now);
    bp.frequency.exponentialRampToValueAtTime(680, now + 0.14);

    const ag = ctx.createGain();
    ag.gain.setValueAtTime(0.0001, now);
    ag.gain.linearRampToValueAtTime(0.32, now + 0.008);
    ag.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    air.connect(bp);
    bp.connect(ag);
    ag.connect(out);
    air.start(now, Math.random() * 0.25, 0.17);
  }

  /** Crystalline Quincy Reishi Spirit Bow summon chime */
  public playBowManifest(): void {
    if (!this.config.aura && !this.config.slashes) return;
    const r = this.ready();
    if (!r) return;
    const { ctx, out, now } = r;

    [880, 1320, 1760, 2640].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq * 0.92, now + idx * 0.018);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.03, now + 0.24 + idx * 0.018);

      const g = ctx.createGain();
      const peak = idx === 0 ? 0.10 : idx === 1 ? 0.08 : 0.05;
      g.gain.setValueAtTime(0.0001, now + idx * 0.018);
      g.gain.linearRampToValueAtTime(peak, now + 0.03 + idx * 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.34 + idx * 0.018);

      osc.connect(g);
      g.connect(out);
      osc.start(now + idx * 0.018);
      osc.stop(now + 0.38 + idx * 0.018);
    });
  }

  /** Elastic Quincy Reishi bowstring draw & spirit particle gather hum */
  public playBowDraw(isHeavy = false): void {
    if (!this.config.aura && !this.config.whooshes) return;
    const r = this.ready();
    if (!r) return;
    const { ctx, out, now } = r;

    const dur = isHeavy ? 0.26 : 0.16;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(isHeavy ? 280 : 360, now);
    osc.frequency.exponentialRampToValueAtTime(isHeavy ? 1180 : 940, now + dur);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 4.5;
    bp.frequency.setValueAtTime(640, now);
    bp.frequency.exponentialRampToValueAtTime(isHeavy ? 2600 : 1900, now + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(isHeavy ? 0.15 : 0.10, now + dur * 0.72);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur + 0.03);

    osc.connect(bp);
    bp.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + dur + 0.05);
  }

  /** Iconic Bleach Quincy Reishi Bowstring TWANG-ZING + supersonic Heilig Pfeil arrow release */
  public playBowRelease(
    style: 'single' | 'tripleFan' | 'rapidStream' | 'lichtRegen' | 'heiligCannon' = 'single',
  ): void {
    if (!this.config.slashes && !this.config.impacts) return;
    const r = this.ready();
    if (!r || !this.whiteNoiseBuf) return;
    const { ctx, out, now } = r;

    const burstCount =
      style === 'lichtRegen'
        ? 5
        : style === 'rapidStream'
          ? 3
          : style === 'tripleFan'
            ? 2
            : 1;
    const spacing = style === 'lichtRegen' ? 0.038 : style === 'rapidStream' ? 0.048 : 0.032;

    for (let b = 0; b < burstCount; b++) {
      const t0 = now + b * spacing;
      const pitchShift = 1 + b * 0.07;

      // 1. Crisp crystalline energy bowstring twang ("PZING!")
      const twang = ctx.createOscillator();
      twang.type = 'triangle';
      const startHz = (style === 'heiligCannon' ? 1450 : 2150) * pitchShift;
      twang.frequency.setValueAtTime(startHz, t0);
      twang.frequency.exponentialRampToValueAtTime(style === 'heiligCannon' ? 180 : 520, t0 + 0.14);

      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.0001, t0);
      tg.gain.linearRampToValueAtTime(style === 'heiligCannon' ? 0.30 : 0.20, t0 + 0.006);
      tg.gain.exponentialRampToValueAtTime(0.0001, t0 + (style === 'heiligCannon' ? 0.32 : 0.18));

      twang.connect(tg);
      tg.connect(out);
      twang.start(t0);
      twang.stop(t0 + 0.34);

      // 2. Supersonic laser-arrow air rip
      const zip = ctx.createBufferSource();
      zip.buffer = this.whiteNoiseBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.Q.value = 3.6;
      hp.frequency.setValueAtTime(4200 * pitchShift, t0);
      hp.frequency.exponentialRampToValueAtTime(980, t0 + 0.15);

      const zg = ctx.createGain();
      zg.gain.setValueAtTime(0.0001, t0);
      zg.gain.linearRampToValueAtTime(style === 'heiligCannon' ? 0.34 : 0.22, t0 + 0.008);
      zg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);

      zip.connect(hp);
      hp.connect(zg);
      zg.connect(out);
      zip.start(t0, Math.random() * 0.2, 0.2);
    }

    // 3. Heavy Reishi beam-cannon sub-boom for Licht Regen & Heilig Cannon finishers
    if (style === 'heiligCannon' || style === 'lichtRegen') {
      const cannon = ctx.createOscillator();
      cannon.type = 'sawtooth';
      cannon.frequency.setValueAtTime(style === 'heiligCannon' ? 210 : 280, now);
      cannon.frequency.exponentialRampToValueAtTime(38, now + 0.42);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2200, now);
      lp.frequency.exponentialRampToValueAtTime(190, now + 0.42);

      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.0001, now);
      cg.gain.linearRampToValueAtTime(0.32, now + 0.015);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);

      cannon.connect(lp);
      lp.connect(cg);
      cg.connect(out);
      cannon.start(now);
      cannon.stop(now + 0.46);
    }
  }

  /** Metallic dual-pistol slide-rack & hammer click ("CHK-CHK!") for Gunslinger openers */
  public playGunCock(): void {
    if (!this.config.slashes && !this.config.aura) return;
    const r = this.ready();
    if (!r || !this.whiteNoiseBuf) return;
    const { ctx, out, now } = r;

    [0, 0.075].forEach((offset, idx) => {
      const t0 = now + offset;
      // Sharp metallic click transient
      const noise = ctx.createBufferSource();
      noise.buffer = this.whiteNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(idx === 0 ? 3200 : 4400, t0);
      bp.Q.value = 5.5;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t0);
      ng.gain.linearRampToValueAtTime(0.24, t0 + 0.004);
      ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.055);
      noise.connect(bp);
      bp.connect(ng);
      ng.connect(out);
      noise.start(t0, Math.random() * 0.2, 0.07);

      // Steel slide ring harmonic
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(idx === 0 ? 1850 : 2420, t0);
      osc.frequency.exponentialRampToValueAtTime(idx === 0 ? 1240 : 1680, t0 + 0.06);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, t0);
      og.gain.linearRampToValueAtTime(0.11, t0 + 0.003);
      og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.07);
      osc.connect(og);
      og.connect(out);
      osc.start(t0);
      osc.stop(t0 + 0.08);
    });
  }

  /** Punchy Shonen Dual-Pistol gunfire (single crack, twin cross-shot, gun-kata burst & twin Cero cannon!) */
  public playGunshot(
    style:
      | 'pistolShot'
      | 'dualCrossShot'
      | 'gunKataBarrage'
      | 'twinCannon'
      | 'single'
      | 'tripleFan'
      | 'rapidStream'
      | 'lichtRegen'
      | 'heiligCannon' = 'pistolShot',
    isHeavy = false,
  ): void {
    if (!this.config.slashes && !this.config.impacts) return;
    const r = this.ready();
    if (!r || !this.whiteNoiseBuf || !this.pinkNoiseBuf) return;
    const { ctx, out, now } = r;

    const shots =
      style === 'gunKataBarrage'
        ? 4
        : style === 'dualCrossShot'
          ? 2
          : style === 'twinCannon'
            ? 2
            : 1;
    const spacing = style === 'gunKataBarrage' ? 0.046 : style === 'dualCrossShot' ? 0.032 : 0.018;

    for (let s = 0; s < shots; s++) {
      const t0 = now + s * spacing;
      const isCannon = style === 'twinCannon';

      // 1. Explosive muzzle crack (bandpass white noise snap)
      const crack = ctx.createBufferSource();
      crack.buffer = this.whiteNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.25;
      bp.frequency.setValueAtTime(isCannon ? 1650 : 2350 + s * 160, t0);
      bp.frequency.exponentialRampToValueAtTime(420, t0 + (isCannon ? 0.24 : 0.12));

      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.0001, t0);
      cg.gain.linearRampToValueAtTime(isCannon ? 0.56 : isHeavy ? 0.44 : 0.34, t0 + 0.003);
      cg.gain.exponentialRampToValueAtTime(0.0001, t0 + (isCannon ? 0.28 : 0.14));

      crack.connect(bp);
      bp.connect(cg);
      cg.connect(out);
      crack.start(t0, Math.random() * 0.25, 0.3);

      // 2. Hand-cannon sub-bass recoil thump
      const thump = ctx.createOscillator();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(isCannon ? 230 : 195, t0);
      thump.frequency.exponentialRampToValueAtTime(isCannon ? 30 : 44, t0 + (isCannon ? 0.32 : 0.14));

      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.0001, t0);
      tg.gain.linearRampToValueAtTime(isCannon ? 0.54 : 0.36, t0 + 0.004);
      tg.gain.exponentialRampToValueAtTime(0.0001, t0 + (isCannon ? 0.34 : 0.16));

      thump.connect(tg);
      tg.connect(out);
      thump.start(t0);
      thump.stop(t0 + 0.36);

      // 3. Subtle brass shell / anime energy ricochet ping
      const ping = ctx.createOscillator();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(3400 + s * 280, t0 + 0.025);
      ping.frequency.exponentialRampToValueAtTime(2200, t0 + 0.13);
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.0001, t0 + 0.025);
      pg.gain.linearRampToValueAtTime(0.065, t0 + 0.032);
      pg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.15);
      ping.connect(pg);
      pg.connect(out);
      ping.start(t0 + 0.025);
      ping.stop(t0 + 0.16);
    }

    // 4. Twin Spirit-Cero Cannon energy roar on finishers
    if (style === 'twinCannon') {
      const roar = ctx.createOscillator();
      roar.type = 'sawtooth';
      roar.frequency.setValueAtTime(260, now);
      roar.frequency.exponentialRampToValueAtTime(48, now + 0.44);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2600, now);
      lp.frequency.exponentialRampToValueAtTime(210, now + 0.44);

      const rg = ctx.createGain();
      rg.gain.setValueAtTime(0.0001, now);
      rg.gain.linearRampToValueAtTime(0.32, now + 0.015);
      rg.gain.exponentialRampToValueAtTime(0.0001, now + 0.46);

      roar.connect(lp);
      lp.connect(rg);
      rg.connect(out);
      roar.start(now);
      roar.stop(now + 0.48);
    }
  }

  /** Iconic DBZ Budokai Burst Zone time-stop hyperspace activation boom + rising plasma whine! */
  public playBurstZoneEnter(): void {
    const r = this.ready();
    if (!r) return;
    const { ctx, out, now } = r;

    // 1. Sub-bass time-stop drop
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(185, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.48);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, now);
    sg.gain.linearRampToValueAtTime(0.65, now + 0.015);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
    sub.connect(sg);
    sg.connect(out);
    sub.start(now);
    sub.stop(now + 0.55);

    // 2. Hyperspace vortex rising harmonic shimmer
    const freqs = [240, 480, 720];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 2.8, now + 0.36);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(idx === 0 ? 0.16 : 0.1, now + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.45);
    });
  }

  /** High-speed Burst Zone strike / deflection clash SFX tailored to the exact weapon matchup! */
  public playClashDeflect(
    clashType:
      | 'fistClash'
      | 'bladeLock'
      | 'kiCatch'
      | 'arrowSlice'
      | 'bulletSlice'
      | 'projectileClash'
      | 'gunFuWeave',
  ): void {
    const r = this.ready();
    if (!r || !this.whiteNoiseBuf) return;
    const { ctx, out, now } = r;

    if (clashType === 'bladeLock' || clashType === 'arrowSlice' || clashType === 'bulletSlice') {
      // Blazing steel-on-steel katana clang / ricochet ping!
      const baseFreqs =
        clashType === 'bulletSlice'
          ? [2450, 3920, 5680]
          : clashType === 'arrowSlice'
            ? [1880, 3120, 4850]
            : [1420, 2380, 3860];
      const jitter = 0.92 + Math.random() * 0.16;
      baseFreqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? 'square' : 'sine';
        osc.frequency.setValueAtTime(f * jitter, now);
        osc.frequency.exponentialRampToValueAtTime(f * jitter * 0.84, now + 0.16);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(idx === 0 ? 0.16 : 0.11, now + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
        osc.connect(g);
        g.connect(out);
        osc.start(now);
        osc.stop(now + 0.21);
      });
    } else if (clashType === 'projectileClash') {
      // Midair Reishi/Bullet plasma detonation crack!
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(920 + Math.random() * 280, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.18);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.28, now + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.22);
    } else {
      // Supersonic anime fist shockwave / ki palm catch boom!
      const punch = ctx.createOscillator();
      punch.type = 'sine';
      punch.frequency.setValueAtTime(clashType === 'kiCatch' ? 280 : 210, now);
      punch.frequency.exponentialRampToValueAtTime(42, now + 0.14);
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(0.0001, now);
      pg.gain.linearRampToValueAtTime(0.42, now + 0.004);
      pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      punch.connect(pg);
      pg.connect(out);
      punch.start(now);
      punch.stop(now + 0.18);
    }

    // Crisp transient shock crack layer
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = this.whiteNoiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = clashType === 'fistClash' ? 1200 : 2800;
    bp.Q.value = 1.4;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(0.28, now + 0.003);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
    nSrc.connect(bp);
    bp.connect(ng);
    ng.connect(out);
    nSrc.start(now, Math.random() * 0.3, 0.12);
  }

  /** Massive Burst Zone deadlock shatter & knockback finisher explosion! */
  public playBurstFinisher(): void {
    const r = this.ready();
    if (!r || !this.pinkNoiseBuf) return;
    const { ctx, out, now } = r;

    const boom = ctx.createOscillator();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(160, now);
    boom.frequency.exponentialRampToValueAtTime(24, now + 0.65);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, now);
    bg.gain.linearRampToValueAtTime(0.7, now + 0.01);
    bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);
    boom.connect(bg);
    bg.connect(out);
    boom.start(now);
    boom.stop(now + 0.72);

    const nSrc = ctx.createBufferSource();
    nSrc.buffer = this.pinkNoiseBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3400, now);
    lp.frequency.exponentialRampToValueAtTime(220, now + 0.58);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(0.45, now + 0.012);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
    nSrc.connect(lp);
    lp.connect(ng);
    ng.connect(out);
    nSrc.start(now, 0, 0.65);
  }

  /** Crisp golden Perfect-Clash counter chime + electric sub-bass surge! */
  public playPerfectClashSurge(): void {
    const r = this.ready();
    if (!r || !this.whiteNoiseBuf) return;
    const { ctx, out, now } = r;

    // Dual harmonic anime parry ring (1480 Hz + 2220 Hz)
    const freqs = [1480, 2220];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f * 1.12, now);
      osc.frequency.exponentialRampToValueAtTime(f, now + 0.045);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(idx === 0 ? 0.28 : 0.18, now + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      osc.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.3);
    });

    // Tight sub-bass counter thump
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(145, now);
    sub.frequency.exponentialRampToValueAtTime(38, now + 0.2);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, now);
    sg.gain.linearRampToValueAtTime(0.5, now + 0.005);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    sub.connect(sg);
    sg.connect(out);
    sub.start(now);
    sub.stop(now + 0.24);

    // Electric spark crackle
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = this.whiteNoiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3200;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(0.24, now + 0.003);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    nSrc.connect(hp);
    hp.connect(ng);
    ng.connect(out);
    nSrc.start(now, Math.random() * 0.2, 0.16);
  }

  /** Heavy arena crater slam + shattered stone crunch when defeated fighter hits the ground */
  public playGroundCraterSlam(): void {
    const r = this.ready();
    if (!r || !this.pinkNoiseBuf) return;
    const { ctx, out, now } = r;

    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(105, now);
    thud.frequency.exponentialRampToValueAtTime(22, now + 0.42);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0001, now);
    tg.gain.linearRampToValueAtTime(0.68, now + 0.006);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
    thud.connect(tg);
    tg.connect(out);
    thud.start(now);
    thud.stop(now + 0.48);

    const crunch = ctx.createBufferSource();
    crunch.buffer = this.pinkNoiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(820, now);
    bp.frequency.exponentialRampToValueAtTime(190, now + 0.36);
    bp.Q.value = 0.85;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.0001, now);
    cg.gain.linearRampToValueAtTime(0.42, now + 0.008);
    cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    crunch.connect(bp);
    bp.connect(cg);
    cg.connect(out);
    crunch.start(now, 0, 0.4);
  }
}

export const combatAudioEngine = new CombatAudioEngine();
